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

/** A commit about to become the branch's: what tells later whether it did, and completes it then. */
export type Attempt = {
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

type AttemptRow = {
  commit_sha: string;
  repo: string;
  branch: string;
  published_to: string;
  url: string;
  files: string;
  changes: string;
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
  attempts: (note: NotePath): Attempt[] =>
    sql
      .exec<AttemptRow>(
        "SELECT commit_sha, repo, branch, published_to, url, files, changes FROM publishing_attempts WHERE note = ? ORDER BY rowid DESC",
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
      })),

  begin: (note: NotePath, { commit, repo, branch, to, url, files, changes }: Attempt): void => {
    sql.exec(
      "INSERT OR REPLACE INTO publishing_attempts (commit_sha, note, repo, branch, published_to, url, files, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      commit,
      note,
      repo,
      branch,
      to,
      url,
      JSON.stringify(files),
      JSON.stringify(changes),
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
  sent: ({ repo, to, files }: Attempt): void => {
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
