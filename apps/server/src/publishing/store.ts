// What a vault keeps of publishing (發布, ADR 0027): the GitHub token, the
// commits it may have made without knowing, and what it last sent of each
// article, by the repo and its place there. VaultObject calls these with its own storage.
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { isSameRepo, type PublishedFile } from "@kushi/core/core/publishing/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import {
  type FilledIn,
  filledIn,
  type PropertyChange,
  type PublishedArticle,
} from "@kushi/core/editor/core/index.ts";

/** The token, and the one repo it was checked with and may be used for. It stays on the server. */
export type GitHubToken = {
  readonly token: string;
  readonly repo: string;
  /** In ISO 8601, where GitHub said so. */
  readonly expires: string | undefined;
};

/**
 * How long a branch may still take a commit after it was asked to: GitHub
 * ends a request after 10 seconds. As long, one who publishes a note has it
 * alone, from when it is claimed, and again from each image sent and each time a branch is asked: should
 * the Worker die, the note is free after.
 */
const MAY_LAND_MS = 60_000;

/** A commit about to become the branch's: what tells later whether it did, and completes it then. */
export type NewAttempt = {
  readonly commit: string;
  readonly repo: string;
  readonly branch: string;
  /** Where the article's file goes in the repo. */
  readonly to: string;
  readonly url: string;
  /** All of the article's files as they are with it, those it did not change too. */
  readonly files: readonly PublishedFile[];
  /** Of an update (更新): a file the commit changes, or takes away. */
  readonly touched?: string | undefined;
  /** Of an update: the files the commit takes away. */
  readonly removed?: readonly string[] | undefined;
  /** It takes the article down (取消發布): all `removed`, and `changes` takes what says it is published out of the note. */
  readonly takesDown?: boolean;
  /** When it is published for the first time: that day, and its English name. */
  readonly day?: Day | undefined;
  readonly name?: string | undefined;
  /** What the note gets once it is published. */
  readonly changes: readonly PropertyChange[];
};
/** One kept, as its end is not known. */
export type Attempt = NewAttempt & {
  /** Where its note is: another one can be of the same article, as a copy is. */
  readonly note: string;
  /** Whether the branch may still take it. */
  readonly mayLand: boolean;
};

/** Where the attempts of a deleted note are kept, `seq` being its place in the trash: no path starts so. */
const inTrash = (seq: number): string => `/trash/${seq}`;

type AttemptRow = {
  commit_sha: string;
  repo: string;
  branch: string;
  published_to: string;
  url: string;
  files: string;
  changes: string;
  asked_at: number;
  note: string;
  touched: string | null;
  removed: string | null;
  day: string | null;
  name: string | null;
  takes_down: number;
};

const listIn = (json: string): readonly unknown[] => {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? parsed : [];
};
const text = (raw: unknown): string => (typeof raw === "string" ? raw : "");

const filesIn = (json: string): PublishedFile[] =>
  listIn(json)
    .filter(isRecord)
    .map(({ path, blob, hash }) => ({
      path: text(path),
      blob: text(blob),
      ...(typeof hash === "string" ? { hash } : {}),
    }));

const changesIn = (json: string): PropertyChange[] =>
  listIn(json)
    .filter(isRecord)
    .map(({ name, was, lines, filledIn: said }) => ({
      name: text(name),
      ...(typeof was === "string" ? { was } : {}),
      ...(typeof said === "string" ? { filledIn: said } : {}),
      lines: Array.isArray(lines) ? lines.map(text) : [],
    }));

const filledInOf = (json: string): FilledIn[] =>
  listIn(json)
    .filter(isRecord)
    .map(({ name, value }) => ({ name: text(name), value: text(value) }));

/** Keeps that git has `blob` for the content `hash`, so that no image is read to find out again. */
const keepBlob = (sql: SqlStorage, hash: string, blob: string): void => {
  sql.exec("INSERT OR REPLACE INTO git_blobs (hash, blob) VALUES (?, ?)", hash, blob);
};

export const publishingStore = (sql: SqlStorage) => ({
  token: (): GitHubToken | undefined => {
    const row = sql
      .exec<{ token: string; repo: string; expires: string | null }>(
        "SELECT token, repo, expires FROM github_token",
      )
      .toArray()[0];
    return row && { token: row.token, repo: row.repo, expires: row.expires ?? undefined };
  },

  /** Has `next` in place of the token there was; undefined for none. */
  setToken: (next: GitHubToken | undefined): void => {
    sql.exec("DELETE FROM github_token");
    if (next === undefined) return;
    sql.exec(
      "INSERT INTO github_token (token, repo, expires) VALUES (?, ?, ?)",
      next.token,
      next.repo,
      next.expires ?? null,
    );
  },

  /** The attempts in `repo` for the note at `note`, and for any other of the article at `to`, the latest first. */
  attempts: (repo: string, note: string, to?: string): Attempt[] =>
    sql
      .exec<AttemptRow>(
        "SELECT * FROM publishing_attempts WHERE lower(repo) = ? AND (note = ? OR published_to = ?) ORDER BY rowid DESC",
        repo.toLowerCase(),
        note,
        to ?? null,
      )
      .toArray()
      .map((row) => ({
        commit: row.commit_sha,
        repo: row.repo,
        branch: row.branch,
        to: row.published_to,
        url: row.url,
        files: filesIn(row.files),
        changes: changesIn(row.changes),
        note: row.note,
        touched: row.touched ?? undefined,
        removed: row.removed === null ? undefined : listIn(row.removed).map(text),
        day: row.day ?? undefined,
        name: row.name ?? undefined,
        takesDown: row.takes_down === 1,
        mayLand: row.asked_at + MAY_LAND_MS > Date.now(),
      })),

  /**
   * Has the note at `note`, and the article at `to` it is published as, for
   * one alone: gives its claim; undefined while another has either.
   */
  claim: (note: NotePath, to: string | undefined): string | undefined => {
    sql.exec("DELETE FROM publishing_claims WHERE since <= ?", Date.now() - MAY_LAND_MS);
    const isClaimed = sql
      .exec("SELECT 1 FROM publishing_claims WHERE note = ? OR article = ?", note, to ?? null)
      .toArray()[0];
    if (isClaimed !== undefined) return undefined;
    const id = crypto.randomUUID();
    sql.exec(
      "INSERT INTO publishing_claims (id, note, since, article) VALUES (?, ?, ?, ?)",
      id,
      note,
      Date.now(),
      to ?? null,
    );
    return id;
  },

  /** Lets go of `claim`: gives where its note is now, unless it was not held any more. */
  release: (claim: string): string | undefined =>
    sql
      .exec<{ note: string }>("DELETE FROM publishing_claims WHERE id = ? RETURNING note", claim)
      .toArray()[0]?.note,

  /** Holds `claim` for as long again; false when it is not held any more. */
  renew: (claim: string): boolean =>
    sql.exec(
      "UPDATE publishing_claims SET since = ? WHERE id = ? AND since > ?",
      Date.now(),
      claim,
      Date.now() - MAY_LAND_MS,
    ).rowsWritten > 0,

  /** The note at `note` goes to the trash, at `seq` in it; another may come to be where it was. */
  trashed: (note: NotePath, seq: number): void => {
    sql.exec("UPDATE publishing_attempts SET note = ? WHERE note = ?", inTrash(seq), note);
  },
  /** That one is back, at `note`. */
  restored: (seq: number, note: NotePath): void => {
    sql.exec("UPDATE publishing_attempts SET note = ? WHERE note = ?", note, inTrash(seq));
  },
  /** Forgets those of notes no longer in the trash. */
  purge: (): void => {
    sql.exec(
      `DELETE FROM publishing_attempts WHERE note GLOB '/trash/*'
     AND substr(note, length('/trash/') + 1) NOT IN (SELECT CAST(seq AS TEXT) FROM trash)`,
    );
  },

  begin: (note: NotePath, attempt: NewAttempt): void => {
    const { commit, repo, branch, to, url, files, changes, touched, removed, day, name } = attempt;
    const takesDown = attempt.takesDown === true ? 1 : 0;
    sql.exec(
      "INSERT OR REPLACE INTO publishing_attempts (commit_sha, note, repo, branch, published_to, url, files, changes, asked_at, touched, removed, day, name, takes_down) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      commit,
      note,
      repo,
      branch,
      to,
      url,
      JSON.stringify(files),
      JSON.stringify(changes),
      Date.now(),
      touched ?? null,
      removed === undefined ? null : JSON.stringify(removed),
      day ?? null,
      name ?? null,
      takesDown,
    );
  },

  /** The attempt with `commit` came to nothing. */
  forget: (commit: string): void => {
    sql.exec("DELETE FROM publishing_attempts WHERE commit_sha = ?", commit);
  },

  /** Where the note of the attempt with `commit` is now; undefined when it is no attempt, or not any more. */
  noteOf: (commit: string): string | undefined =>
    sql
      .exec<{ note: string }>("SELECT note FROM publishing_attempts WHERE commit_sha = ?", commit)
      .toArray()[0]?.note,

  /**
   * Keeps the files `attempt` sent as those of its article, in place of any
   * before: once, as others may be sent before its note is back from the trash.
   */
  sent: ({ commit, repo, to, files, day, name, changes }: NewAttempt): void => {
    if (files.length === 0) return;
    sql.exec(
      "UPDATE publishing_attempts SET files = '[]', removed = NULL WHERE commit_sha = ?",
      commit,
    );
    const key = [repo.toLowerCase(), to] as const;
    const isFirst = day !== undefined && name !== undefined;
    const before = isFirst ? [] : publishingStore(sql).filled(repo, to);
    if (isFirst) {
      sql.exec(
        "INSERT OR REPLACE INTO published_articles (repo, published_to, day, name) VALUES (?, ?, ?, ?)",
        ...[...key, day, name],
      );
    }
    // Where what was filled in before is not known, neither is all of it now.
    if (before !== undefined) {
      const now = filledIn(changes);
      const kept = before.filter((each) => !now.some(({ name: other }) => other === each.name));
      sql.exec(
        "UPDATE published_articles SET filled = ? WHERE repo = ? AND published_to = ?",
        ...[JSON.stringify([...kept, ...now]), ...key],
      );
    }
    sql.exec("DELETE FROM published_files WHERE repo = ? AND published_to = ?", ...key);
    for (const { path, blob, hash } of files) {
      if (hash !== undefined) keepBlob(sql, hash, blob);
      sql.exec(
        "INSERT INTO published_files (repo, published_to, path, blob) VALUES (?, ?, ?, ?)",
        ...key,
        path,
        blob,
      );
    }
  },

  /**
   * The article of `attempt` is taken down: forgets what was sent of it, and
   * every try to publish it, so that none gives a note back that it is published.
   * Once, as `sent`: it may be published there again before its note is back.
   */
  takenDown: ({ commit, repo, to, removed }: NewAttempt): void => {
    if (removed === undefined) return;
    sql.exec("UPDATE publishing_attempts SET removed = NULL WHERE commit_sha = ?", commit);
    const key = [repo.toLowerCase(), to] as const;
    for (const table of ["published_files", "published_articles"]) {
      sql.exec(`DELETE FROM ${table} WHERE repo = ? AND published_to = ?`, ...key);
    }
    sql.exec(
      "DELETE FROM publishing_attempts WHERE lower(repo) = ? AND published_to = ? AND takes_down = 0",
      ...key,
    );
  },

  /** The files below `folder` that were sent of any article in `repo` but the one at `to`. */
  ofOthers: (repo: string, to: string, folder: string): string[] =>
    sql
      .exec<{ path: string }>(
        // Everything inside sorts between "<folder>/" and "<folder>0" ('0' follows '/').
        "SELECT path FROM published_files WHERE repo = ? AND published_to <> ? AND path > ? AND path < ?",
        ...[repo.toLowerCase(), to, `${folder}/`, `${folder}0`],
      )
      .toArray()
      .map(({ path }) => path),

  /** What is known of the article at `to` in `repo`. */
  article: (repo: string, to: string): PublishedArticle => {
    const key = [repo.toLowerCase(), to] as const;
    const files = sql
      .exec<{ path: string; blob: string; hash: string | null }>(
        "SELECT path, published_files.blob, hash FROM published_files LEFT JOIN git_blobs USING (blob) WHERE repo = ? AND published_to = ? ORDER BY published_files.rowid",
        ...key,
      )
      .toArray()
      .map(({ path, blob, hash }) => ({ path, blob, ...(hash === null ? {} : { hash }) }));
    const first = sql
      .exec<{ day: string; name: string }>(
        "SELECT day, name FROM published_articles WHERE repo = ? AND published_to = ?",
        ...key,
      )
      .toArray()[0];
    return { files: files.length === 0 ? undefined : files, ...first };
  },

  /** What Kushi filled in in the note of that article; undefined for one from before that was kept. */
  filled: (repo: string, to: string): FilledIn[] | undefined => {
    const json = sql
      .exec<{ filled: string | null }>(
        "SELECT filled FROM published_articles WHERE repo = ? AND published_to = ?",
        ...[repo.toLowerCase(), to],
      )
      .toArray()[0]?.filled;
    return json == null ? undefined : filledInOf(json);
  },

  keepBlob: (hash: string, blob: string): void => keepBlob(sql, hash, blob),
  /** The hash git has of the content `hash`; undefined while nobody worked it out. */
  blobOf: (hash: string): string | undefined =>
    sql.exec<{ blob: string }>("SELECT blob FROM git_blobs WHERE hash = ?", hash).toArray()[0]
      ?.blob,
});

/** Whether `token` may be used for `repo`. */
export const isTokenFor = (token: GitHubToken, repo: string): boolean =>
  isSameRepo(token.repo, repo);
