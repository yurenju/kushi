// What a vault keeps of publishing (發布, ADR 0027): the GitHub token, the
// commits it may have made without knowing, and what it last sent of each
// article. VaultObject calls these with its own storage.
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { isSameRepo } from "@kushi/core/core/publishing/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { PropertyChange } from "@kushi/core/editor/core/index.ts";
import type { SentFile } from "./github.ts";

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
  readonly files: readonly SentFile[];
  /** What the note gets once it is published. */
  readonly changes: readonly PropertyChange[];
};
/** One kept, as its end is not known. */
export type Attempt = NewAttempt & {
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
};

const listIn = (json: string): readonly unknown[] => {
  const parsed: unknown = JSON.parse(json);
  return Array.isArray(parsed) ? parsed : [];
};
const text = (raw: unknown): string => (typeof raw === "string" ? raw : "");

const filesIn = (json: string): SentFile[] =>
  listIn(json)
    .filter(isRecord)
    .map(({ path, blob }) => ({ path: text(path), blob: text(blob) }));

const changesIn = (json: string): PropertyChange[] =>
  listIn(json)
    .filter(isRecord)
    .map(({ name, was, lines }) => ({
      name: text(name),
      ...(typeof was === "string" ? { was } : {}),
      lines: Array.isArray(lines) ? lines.map(text) : [],
    }));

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

  /** The attempts for the note at `note`, the latest first. */
  attempts: (note: string): Attempt[] =>
    sql
      .exec<AttemptRow>(
        "SELECT commit_sha, repo, branch, published_to, url, files, changes, asked_at FROM publishing_attempts WHERE note = ? ORDER BY rowid DESC",
        note,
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
        mayLand: row.asked_at + MAY_LAND_MS > Date.now(),
      })),

  /** Has the note at `note` for one alone: gives its claim; undefined while another has it. */
  claim: (note: NotePath): string | undefined => {
    sql.exec("DELETE FROM publishing_claims WHERE since <= ?", Date.now() - MAY_LAND_MS);
    const isClaimed = sql.exec("SELECT 1 FROM publishing_claims WHERE note = ?", note).toArray()[0];
    if (isClaimed !== undefined) return undefined;
    const id = crypto.randomUUID();
    sql.exec(
      "INSERT INTO publishing_claims (id, note, since) VALUES (?, ?, ?)",
      id,
      note,
      Date.now(),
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

  begin: (note: NotePath, { commit, repo, branch, to, url, files, changes }: NewAttempt): void => {
    sql.exec(
      "INSERT OR REPLACE INTO publishing_attempts (commit_sha, note, repo, branch, published_to, url, files, changes, asked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      commit,
      note,
      repo,
      branch,
      to,
      url,
      JSON.stringify(files),
      JSON.stringify(changes),
      Date.now(),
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

  /** Keeps the files `attempt` sent as those of its article, in place of any before. */
  sent: ({ repo, to, files }: NewAttempt): void => {
    const key = [repo.toLowerCase(), to] as const;
    sql.exec("DELETE FROM published_files WHERE repo = ? AND published_to = ?", ...key);
    for (const { path, blob } of files) {
      sql.exec(
        "INSERT INTO published_files (repo, published_to, path, blob) VALUES (?, ?, ?, ?)",
        ...key,
        path,
        blob,
      );
    }
  },
});

/** Whether `token` may be used for `repo`. */
export const isTokenFor = (token: GitHubToken, repo: string): boolean =>
  isSameRepo(token.repo, repo);
