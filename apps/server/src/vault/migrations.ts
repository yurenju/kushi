// The SQL schema of a vault's Durable Object, and how an existing vault gets
// there: when the object starts, it runs every migration its database has
// not had yet. (Not to be confused with the `migrations` in wrangler.jsonc,
// which declare the Durable Object classes.)
import { panic } from "@kushi/core/lib/result/index.ts";
import { PATH_KEY_BYTES } from "@kushi/core/sync/diagnostics/index.ts";
import { taskStorePath } from "@kushi/core/core/tasks/task-store-path.ts";
import { linkNamesIn, noteTitleOf } from "@kushi/core/editor/core/index.ts";

/** Puts the names the links of the note at `path`, whose text is `text`, point to in the link index. */
export const indexLinks = (sql: SqlStorage, path: string, text: string): void => {
  sql.exec("DELETE FROM links WHERE source = ?", path);
  for (const name of linkNamesIn(text)) {
    sql.exec("INSERT INTO links (source, name) VALUES (?, ?)", path, name);
  }
};

/** One step of the schema. It runs once per vault, inside a transaction. */
export type Migration = (sql: SqlStorage) => void;

/**
 * The vault's schema, oldest step first. Append only: a vault that has had a
 * step never runs it again, so editing one that has shipped changes nothing
 * for existing vaults.
 */
export const VAULT_MIGRATIONS: readonly Migration[] = [
  // The file list: every file and directory (so empty directories survive),
  // with the version the protocol compares and the content hash.
  (sql) => {
    sql.exec(`
      CREATE TABLE files (
        path TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('file', 'directory')),
        version TEXT NOT NULL,
        hash TEXT
      )
    `);
  },
  // A note's current text (NULL for attachments, which live in R2 by their
  // hash, and for directories), and the change log a cursor counts into.
  (sql) => {
    sql.exec("ALTER TABLE files ADD COLUMN text TEXT");
    sql.exec("CREATE TABLE changes (seq INTEGER PRIMARY KEY AUTOINCREMENT, event TEXT NOT NULL)");
  },
  // The search index: every note's text in an FTS5 trigram index, for
  // substring queries of three characters or more. Kept by triggers, so any
  // change to `files` (a write, a delete, a path that moves) reaches it.
  // Keyed by path rather than rowid: `files` has no INTEGER PRIMARY KEY, so
  // its rowids may change. INSERT OR REPLACE fires no delete trigger, hence
  // the delete in the insert trigger.
  (sql) => {
    sql.exec(
      "CREATE VIRTUAL TABLE note_search USING fts5(path UNINDEXED, text, tokenize = 'trigram')",
    );
    sql.exec(`
      CREATE TRIGGER note_search_insert AFTER INSERT ON files BEGIN
        DELETE FROM note_search WHERE path = new.path;
        INSERT INTO note_search (path, text) SELECT new.path, new.text WHERE new.text IS NOT NULL;
      END
    `);
    sql.exec(`
      CREATE TRIGGER note_search_update AFTER UPDATE ON files BEGIN
        DELETE FROM note_search WHERE path = old.path;
        INSERT INTO note_search (path, text) SELECT new.path, new.text WHERE new.text IS NOT NULL;
      END
    `);
    sql.exec(`
      CREATE TRIGGER note_search_delete AFTER DELETE ON files BEGIN
        DELETE FROM note_search WHERE path = old.path;
      END
    `);
    sql.exec(
      "INSERT INTO note_search (path, text) SELECT path, text FROM files WHERE text IS NOT NULL",
    );
  },
  // The link index (連結索引): for each note, the names of the files its links
  // point to (`linkNameOf`), so a move looks only at the notes it may change.
  // The notes already stored are indexed here.
  (sql) => {
    sql.exec(`
      CREATE TABLE links (
        source TEXT NOT NULL,
        name TEXT NOT NULL,
        PRIMARY KEY (source, name)
      ) WITHOUT ROWID
    `);
    sql.exec("CREATE INDEX links_by_name ON links (name)");
    const notes = sql
      .exec<{ path: string; text: string }>(
        "SELECT path, text FROM files WHERE kind = 'file' AND text IS NOT NULL",
      )
      .toArray();
    for (const { path, text } of notes) indexLinks(sql, path, text);
  },
  // History (歷史版本) and the trash (垃圾桶). Each file's versions, by `seq`
  // in the order they started; a version's content is a note's text, or the
  // hash of an attachment in R2. The device is the OAuth grant that wrote it.
  // Each file already stored starts with one version, its current content,
  // saved now.
  (sql) => {
    sql.exec(`
      CREATE TABLE history (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL,
        started_at INTEGER NOT NULL,
        saved_at INTEGER NOT NULL,
        device TEXT NOT NULL,
        hash TEXT NOT NULL,
        text TEXT
      )
    `);
    sql.exec("CREATE INDEX history_by_path ON history (path, seq)");
    sql.exec(`
      CREATE TABLE trash (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        path TEXT NOT NULL,
        deleted_at INTEGER NOT NULL,
        hash TEXT NOT NULL,
        text TEXT
      )
    `);
    sql.exec(
      `INSERT INTO history (path, started_at, saved_at, device, hash, text)
       SELECT path, ?, ?, '', hash, text FROM files WHERE kind = 'file' ORDER BY path`,
      Date.now(),
      Date.now(),
    );
  },
  // What an append (追加) sent with an Idempotency-Key answered, by the
  // credential that sent it and the key, so the same append sent again is
  // answered the same without appending twice.
  (sql) => {
    sql.exec(`
      CREATE TABLE appends (
        credential TEXT NOT NULL,
        key TEXT NOT NULL,
        appended_at INTEGER NOT NULL,
        result TEXT NOT NULL,
        PRIMARY KEY (credential, key)
      ) WITHOUT ROWID
    `);
    sql.exec("CREATE INDEX appends_by_time ON appends (appended_at)");
  },
  // The activity log (活動紀錄, ADR 0016): who made each change (the actor
  // `actorOf` gives: a grant, or an integration key) and when, in
  // milliseconds. Changes logged before this step have neither, and the
  // activity log leaves them out.
  (sql) => {
    sql.exec("ALTER TABLE changes ADD COLUMN actor TEXT");
    sql.exec("ALTER TABLE changes ADD COLUMN at INTEGER");
  },
  // The reports (回報) devices send to the activity log: what only a client
  // knows. `id` is the client's, so a report sent again is logged once;
  // `problem` is whether `isProblem` takes its event for one, as it was
  // logged.
  (sql) => {
    sql.exec(`
      CREATE TABLE reports (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL UNIQUE,
        actor TEXT NOT NULL,
        at INTEGER NOT NULL,
        event TEXT NOT NULL,
        problem INTEGER NOT NULL
      )
    `);
    sql.exec("CREATE INDEX reports_by_time ON reports (at, seq)");
  },
  // When each file was last modified (修改時間), in milliseconds: the last
  // write a client made, which moves and the links rewritten for them keep.
  // NULL for directories. A file already stored gets the time its current
  // version was saved: the history at its path may also hold, with a later
  // `seq`, the versions of a deleted file that was there before it, told
  // apart by the hash. The search index's update trigger is made anew for
  // the columns the index holds, so that a new time does not index the note
  // again: that scans the whole index, once for every file here.
  (sql) => {
    sql.exec("ALTER TABLE files ADD COLUMN modified_at INTEGER");
    sql.exec("DROP TRIGGER note_search_update");
    sql.exec(`
      CREATE TRIGGER note_search_update AFTER UPDATE OF path, text ON files BEGIN
        DELETE FROM note_search WHERE path = old.path;
        INSERT INTO note_search (path, text) SELECT new.path, new.text WHERE new.text IS NOT NULL;
      END
    `);
    sql.exec(
      `UPDATE files SET modified_at = COALESCE(
         (SELECT saved_at FROM history WHERE history.path = files.path
          ORDER BY history.hash = files.hash DESC, seq DESC LIMIT 1),
         ?)
       WHERE kind = 'file'`,
      Date.now(),
    );
  },
  // The vault's key for path tokens (路徑代號, ADR 0019): one row, random, in
  // hex. It never changes, as the tokens in the Diagnostic Log are made with it.
  (sql) => {
    sql.exec("CREATE TABLE path_key (key TEXT NOT NULL)");
    const key = [...crypto.getRandomValues(new Uint8Array(PATH_KEY_BYTES))]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    sql.exec("INSERT INTO path_key (key) VALUES (?)", key);
  },
  // Text here is no longer only a note's: the task store (任務庫) keeps its
  // text too, and only notes are searched and have links. The search index's
  // triggers leave every other file alone, by its path as `isNote` tells it,
  // which also spares a write of one the scan of the whole index a DELETE by
  // path takes. A note renamed to something else, still indexed until now,
  // leaves both indexes.
  (sql) => {
    sql.exec("DROP TRIGGER note_search_insert");
    sql.exec("DROP TRIGGER note_search_update");
    sql.exec(`
      CREATE TRIGGER note_search_insert AFTER INSERT ON files
      WHEN substr(new.path, -3) = '.md' BEGIN
        DELETE FROM note_search WHERE path = new.path;
        INSERT INTO note_search (path, text) SELECT new.path, new.text WHERE new.text IS NOT NULL;
      END
    `);
    sql.exec(`
      CREATE TRIGGER note_search_update AFTER UPDATE OF path, text ON files
      WHEN substr(old.path, -3) = '.md' OR substr(new.path, -3) = '.md' BEGIN
        DELETE FROM note_search WHERE path = old.path;
        INSERT INTO note_search (path, text) SELECT new.path, new.text
          WHERE new.text IS NOT NULL AND substr(new.path, -3) = '.md';
      END
    `);
    sql.exec("DELETE FROM note_search WHERE substr(path, -3) <> '.md'");
    sql.exec("DELETE FROM links WHERE substr(source, -3) <> '.md'");
  },
  // Whether a version was saved as a file whose old text goes after 30 days
  // (`forgetsOldText`). Until now that was only the task store: a version with
  // text at a canvas's path was a note's, renamed since, and a note's stay.
  (sql) => {
    sql.exec("ALTER TABLE history ADD COLUMN passing INTEGER NOT NULL DEFAULT 0");
    sql.exec("UPDATE history SET passing = 1 WHERE path = ?", taskStorePath);
  },
  // Publishing (發布, ADR 0027): the GitHub token, of which there is one at
  // most; the commits made for a note until it is known whether the branch
  // took them, so that a second try does not publish it twice; the notes being
  // published now, one request having each; and the blob of each file last sent, by the article's own (`published_to`).
  (sql) => {
    sql.exec("CREATE TABLE github_token (token TEXT NOT NULL, repo TEXT NOT NULL, expires TEXT)");
    sql.exec(`
      CREATE TABLE publishing_attempts (
        commit_sha TEXT PRIMARY KEY,
        note TEXT NOT NULL,
        repo TEXT NOT NULL,
        branch TEXT NOT NULL,
        published_to TEXT NOT NULL,
        url TEXT NOT NULL,
        files TEXT NOT NULL,
        changes TEXT NOT NULL,
        asked_at INTEGER NOT NULL
      )
    `);
    sql.exec(
      "CREATE TABLE publishing_claims (id TEXT PRIMARY KEY, note TEXT NOT NULL, since INTEGER NOT NULL)",
    );
    sql.exec(`
      CREATE TABLE published_files (
        repo TEXT NOT NULL,
        published_to TEXT NOT NULL,
        path TEXT NOT NULL,
        blob TEXT NOT NULL,
        PRIMARY KEY (repo, published_to, path)
      )
    `);
  },
  // Updating (更新) what is published: a file the commit of an attempt changes,
  // those it takes away,
  // the article being updated, which copies of a note share, and the day and
  // the name each got when it was first published. `git_blobs` has the hash
  // git gives an image by the vault's own: with it, what was sent is told
  // from what would be now without reading an image.
  (sql) => {
    for (const column of ["touched", "removed", "day", "name"]) {
      sql.exec(`ALTER TABLE publishing_attempts ADD COLUMN ${column} TEXT`);
    }
    sql.exec("ALTER TABLE publishing_claims ADD COLUMN article TEXT");
    sql.exec(`
      CREATE TABLE published_articles (
        repo TEXT NOT NULL,
        published_to TEXT NOT NULL,
        day TEXT NOT NULL,
        name TEXT NOT NULL,
        PRIMARY KEY (repo, published_to)
      )
    `);
    sql.exec("CREATE TABLE git_blobs (hash TEXT PRIMARY KEY, blob TEXT NOT NULL)");
    sql.exec("CREATE INDEX git_blobs_by_blob ON git_blobs (blob)");
  },
  // Taking an article down (取消發布): whether that is what an attempt is for,
  // and what Kushi filled in in the note, to take out: null where that was not kept.
  (sql) => {
    sql.exec("ALTER TABLE publishing_attempts ADD COLUMN takes_down INTEGER NOT NULL DEFAULT 0");
    sql.exec("ALTER TABLE published_articles ADD COLUMN filled TEXT");
  },
  // What each note says for its title (筆記標題, `noteTitleOf`), worked out as
  // it is stored; NULL for one that says nothing, and for what is not kept as
  // text here. The notes already stored are read for theirs, one at a time,
  // and only those with properties: no other has any.
  (sql) => {
    sql.exec("ALTER TABLE files ADD COLUMN title TEXT");
    const titles: (readonly [path: string, title: string])[] = [];
    const notes = sql.exec<{ path: string; text: string }>(
      "SELECT path, text FROM files WHERE substr(text, 1, 3) = '---' OR substr(text, 2, 3) = '---'",
    );
    for (const { path, text } of notes) {
      const title = noteTitleOf(text);
      if (title !== undefined) titles.push([path, title]);
    }
    for (const [path, title] of titles) {
      sql.exec("UPDATE files SET title = ? WHERE path = ?", title, path);
    }
  },
  // While a vault was deleted (最近刪除的筆記庫), none of its time ran: after it
  // is restored, what was not yet forgotten from before `since` then stays so
  // until `until`. One row, or none.
  (sql) => {
    sql.exec("CREATE TABLE restored (since INTEGER NOT NULL, until INTEGER NOT NULL)");
  },
];

// Workers do not allow `PRAGMA user_version`, so the version has a table.
const createVersionTable = (sql: SqlStorage): void => {
  sql.exec("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)");
};

/** How many migrations the database has had; 0 for one no migration has touched. */
export const schemaVersion = (storage: DurableObjectStorage): number => {
  const table = storage.sql
    .exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'")
    .toArray();
  if (table.length === 0) return 0;
  const rows = storage.sql
    .exec<{ version: number }>("SELECT version FROM schema_version")
    .toArray();
  return rows[0]?.version ?? 0;
};

/**
 * Brings the database up to the end of `migrations`: runs, in order, each one
 * it has not had. Each runs in a transaction with the version it reaches, so
 * one that throws leaves the database at the step before it.
 */
export const migrate = (storage: DurableObjectStorage, migrations: readonly Migration[]): void => {
  const current = schemaVersion(storage);
  if (current > migrations.length) {
    panic(
      `The schema is at version ${current}, newer than this server's ${migrations.length}. ` +
        "An older server version must not run against an object a newer one has migrated.",
    );
  }
  migrations.slice(current).forEach((migration, index) => {
    storage.transactionSync(() => {
      createVersionTable(storage.sql);
      migration(storage.sql);
      storage.sql.exec("DELETE FROM schema_version");
      storage.sql.exec("INSERT INTO schema_version (version) VALUES (?)", current + index + 1);
    });
  });
};
