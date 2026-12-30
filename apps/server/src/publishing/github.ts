// GitHub's side of publishing (發布): its REST API, as far as putting files
// into a branch as one commit needs it (https://docs.github.com/en/rest/git).
// The token goes to `API` alone and no redirect is followed. Nothing here
// logs, and what GitHub says of an error stays here.
import {
  type AsyncResult,
  err,
  fail,
  fromPromise,
  gen,
  ok,
  type Result,
  tryCatch,
} from "@kushi/core/lib/result/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import type { PublishingProblem, PublishingRefusal } from "@kushi/core/sync/publishing-http.ts";
import { base64Body, base64BodyLength } from "./base64-body.ts";

const API = "https://api.github.com";
const TIMEOUT_MS = 10_000;
/** An image has longer: 20 MB of it are 27 MB on the way. Less than a note stays claimed (store.ts). */
const IMAGE_TIMEOUT_MS = 30_000;

/** The tree of no files, the same in every repo. GitHub may make it, and answers 404 to who asks for it. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** GitHub did not do what was asked: why, in the words the app is told. */
export class GitHubSaysNo {
  readonly _tag = "GitHubSaysNo";
  constructor(
    readonly problem: PublishingProblem,
    /** What it is about, where the app is told that too. */
    readonly about?: Pick<PublishingRefusal, "changed" | "occupied" | "removal">,
  ) {}
}

type Asked<T> = AsyncResult<T, GitHubSaysNo>;
type Answer = { readonly status: number; readonly headers: Headers; readonly body: unknown };

const no = (problem: PublishingProblem): Result<never, GitHubSaysNo> =>
  err(new GitHubSaysNo(problem));

/** The branch as it was: the commit it was at, and that one's tree. */
export type Head = { readonly commit: string; readonly tree: string };
/** A file to put in the repo: where, and the hash of its blob there; null takes away the one there is, of whatever kind. */
export type SentFile = { readonly path: string; readonly blob: string | null } & Partial<FileKind>;
/** What git has a file as: `mode` tells one that runs, a link, and another repo. */
type FileKind = { readonly mode: string; readonly type: string };
/** A folder as it is: the hash of its tree, and every file below it. */
export type Folder = {
  readonly tree: string;
  readonly files: readonly ({ readonly path: string } & FileKind)[];
};

const stringIn = (raw: unknown, key: string): string | undefined => {
  const value = isRecord(raw) ? raw[key] : undefined;
  return typeof value === "string" ? value : undefined;
};
const recordIn = (raw: unknown, key: string): unknown => (isRecord(raw) ? raw[key] : undefined);

/** What GitHub's 403 says when the token may not do something, whatever it may do besides. */
const isOutOfReach = ({ body }: Answer): boolean =>
  /^Resource not accessible by/.test(stringIn(body, "message") ?? "");

/** Whether GitHub says to come back later: its two limits, which are a 403 or a 429. */
const isLimited = ({ status, headers, body }: Answer): boolean =>
  status === 429 ||
  (status === 403 &&
    (headers.get("x-ratelimit-remaining") === "0" ||
      headers.has("retry-after") ||
      /rate limit/i.test(stringIn(body, "message") ?? "")));

/** When a token expires, from GitHub's header for it: `2027-12-30 08:00:00 UTC`, or with `+0800`. */
const expiryIn = (headers: Headers): string | undefined => {
  const said = headers.get("github-authentication-token-expiration") ?? "";
  const [, day, time, zone] = /^(\S+) (\S+) (UTC|[+-]\d{4})$/.exec(said) ?? [];
  const at = Date.parse(`${day}T${time}${zone === "UTC" ? "Z" : zone}`);
  return Number.isNaN(at) ? undefined : new Date(at).toISOString();
};

/** `path` in a URL, its `/` kept. */
const inUrl = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The branch `branch` of `repo`, asked about and written to with `token`. */
export const gitHubBranch = (token: string, repo: string, branch: string) => {
  let expires: string | undefined;

  /** The trees read so far: what a tree's hash stands for never changes. */
  const trees = new Map<string, Answer>([
    [EMPTY_TREE, { status: 200, headers: new Headers(), body: { tree: [] } }],
  ]);

  /** Asks GitHub; `body` is JSON to be, or a stream of JSON. */
  const ask = async (method: string, path: string, body?: unknown): Asked<Answer> => {
    const isStream = body instanceof ReadableStream;
    const answered = await fromPromise(
      async (): Promise<Answer> => {
        const response = await fetch(`${API}/repos/${repo}${path}`, {
          method,
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "Kushi",
            "X-GitHub-Api-Version": "2026-03-10",
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          ...(body === undefined ? {} : { body: isStream ? body : JSON.stringify(body) }),
          redirect: "manual",
          signal: AbortSignal.timeout(isStream ? IMAGE_TIMEOUT_MS : TIMEOUT_MS),
        });
        const text = await response.text();
        const parsed = tryCatch(
          (): unknown => JSON.parse(text),
          () => undefined,
        );
        return {
          status: response.status,
          headers: response.headers,
          body: parsed._tag === "Ok" ? parsed.value : undefined,
        };
      },
      () => new GitHubSaysNo("unreachable"),
    );
    if (answered._tag === "Err") return answered;
    const { status, headers } = answered.value;
    expires = expiryIn(headers) ?? expires;
    if (status === 401) return no("tokenRefused");
    if (isLimited(answered.value)) return no("limited");
    if (status >= 500 || status === 408) return no("unreachable");
    // Renamed or moved: the token goes nowhere it was not checked for.
    return status >= 300 && status < 400 ? no("noRepo") : answered;
  };

  /** The SHA in an answer that made something; a token that may only read gets a 403, or a 404. A 422 is `invalid`. */
  const made = async (
    path: string,
    body: unknown,
    invalid: PublishingProblem = "unreachable",
  ): Asked<string> => {
    const answered = await ask("POST", path, body);
    if (answered._tag === "Err") return answered;
    const { status, body: said } = answered.value;
    const sha = stringIn(said, "sha");
    if (status === 201 && sha !== undefined) return ok(sha);
    if (status === 403 || status === 404) return no("noWriting");
    return no(status === 422 ? invalid : "unreachable");
  };

  /** The commit the branch is at now. */
  const at = async (): Asked<string> => {
    const answered = await ask("GET", `/git/ref/heads/${inUrl(branch)}`);
    if (answered._tag === "Err") return answered;
    const { status, body } = answered.value;
    const sha = stringIn(recordIn(body, "object"), "sha");
    if (status === 200 && sha !== undefined) return ok(sha);
    if (status === 403) return no("noRepo");
    // A repo with no commits yet has no branches: a 409.
    if (status !== 404) return no(status === 409 ? "noBranch" : "unreachable");
    const there = await ask("GET", "");
    if (there._tag === "Err") return there;
    return no(there.value.status === 200 ? "noBranch" : "noRepo");
  };

  const writeBlob = (content: string): Asked<string> =>
    made("/git/blobs", { content, encoding: "utf-8" });

  /** What the tree `sha` has in it; with `?recursive=1` after it, all that is below too. */
  const treeAt = async (sha: string): Asked<Answer> => {
    const known = trees.get(sha);
    if (known !== undefined) return ok(known);
    const answered = await ask("GET", `/git/trees/${sha}`);
    if (answered._tag === "Ok" && answered.value.status === 200) trees.set(sha, answered.value);
    return answered;
  };

  /** What is at `path` in `head`: its type, and its hash; undefined for nothing. */
  const entryAt = async (
    { tree }: Head,
    path: string,
  ): Asked<{ readonly type: string; readonly sha: string } | undefined> => {
    const names = path.split("/");
    let last = { type: "tree", sha: tree };
    for (const name of names) {
      // A file on the way there.
      if (last.type !== "tree") return ok({ type: "", sha: "" });
      const answered = await treeAt(last.sha);
      if (answered._tag === "Err") return answered;
      const { status, body } = answered.value;
      const entries = recordIn(body, "tree");
      if (status !== 200 || !Array.isArray(entries)) return no("unreachable");
      const entry: unknown = entries.find((each) => stringIn(each, "path") === name);
      // Too many files for one answer: the rest is not known.
      if (entry === undefined && recordIn(body, "truncated") === true) return no("unreachable");
      if (entry === undefined) return ok(undefined);
      last = { type: stringIn(entry, "type") ?? "", sha: stringIn(entry, "sha") ?? "" };
    }
    return ok(last);
  };

  return {
    /**
     * Whether the token may write to the branch, and when it expires. GitHub
     * tells of a repo what the person may do, not the token, so a blob is
     * written: no commit has it, so nobody sees it and git throws it away.
     */
    check: (): Asked<{ readonly expires: string | undefined }> =>
      gen(async function* () {
        yield* await at();
        yield* await writeBlob("Kushi checks that it may write here.\n");
        return { expires };
      }),

    head: (): Asked<Head> =>
      gen(async function* () {
        const commit = yield* await at();
        const { body } = yield* await ask("GET", `/git/commits/${commit}`);
        const tree = stringIn(recordIn(body, "tree"), "sha");
        return tree === undefined ? yield* fail(new GitHubSaysNo("unreachable")) : { commit, tree };
      }),

    writeBlob,

    /** Makes a blob of `content`, `size` bytes, which goes from there to GitHub without being kept here. */
    writeImage: (content: R2ObjectBody["body"], size: number): Asked<string> => {
      // Its length is known, so GitHub is told it.
      const { readable, writable } = new FixedLengthStream(base64BodyLength(size));
      // Should either end fail, so does the request, which tells of it.
      void base64Body(content)
        .pipeTo(writable)
        .catch(() => undefined);
      return made("/git/blobs", readable);
    },

    /**
     * The hash of the blob at `path` in `head`; undefined when nothing is
     * there, "" for something else: a folder, or a file on the way to it, which
     * GitHub does not say what it does with when a tree is made below it.
     */
    blobAt: (head: Head, path: string): Asked<string | undefined> =>
      gen(async function* () {
        const entry = yield* await entryAt(head, path);
        return entry && (entry.type === "blob" ? entry.sha : "");
      }),

    /** The folder at `path` in `head`; undefined when there is none. */
    folderAt: (head: Head, path: string): Asked<Folder | undefined> =>
      gen(async function* () {
        const entry = yield* await entryAt(head, path);
        if (entry?.type !== "tree") return undefined;
        const { status, body } = yield* await treeAt(`${entry.sha}?recursive=1`);
        const entries = recordIn(body, "tree");
        if (status !== 200 || !Array.isArray(entries)) return yield* no("unreachable");
        // More files than GitHub lists at once are many more than any article has.
        if (recordIn(body, "truncated") === true) return yield* no("tooManyFiles");
        const files = entries.flatMap((each) => {
          const [name = "", mode = "", type = ""] = ["path", "mode", "type"].map((key) =>
            stringIn(each, key),
          );
          return type === "tree" ? [] : [{ path: `${path}/${name}`, mode, type }];
        });
        return { tree: entry.sha, files };
      }),

    /** Whether `commit` is one of the last that changed `path` on the branch. */
    hasCommit: async (commit: string, path: string): Asked<boolean> => {
      const query = new URLSearchParams({ sha: branch, path, per_page: "100" });
      const answered = await ask("GET", `/commits?${query.toString()}`);
      if (answered._tag === "Err") return answered;
      const { status, body } = answered.value;
      if (status !== 200 || !Array.isArray(body)) return no("unreachable");
      return ok(body.some((each) => stringIn(each, "sha") === commit));
    },

    /** A commit on top of `head` that has `files` as they are to be, which no branch has yet. */
    commit: (head: Head, files: readonly SentFile[], message: string): Asked<string> =>
      gen(async function* () {
        const tree = yield* await made(
          "/git/trees",
          {
            ...(head.tree === EMPTY_TREE ? {} : { base_tree: head.tree }),
            tree: files.map(({ path, blob, mode = "100644", type = "blob" }) => ({
              ...{ path, mode, type },
              sha: blob,
            })),
          },
          // All of them are there: what it does not take is that nothing is left.
          files.every(({ blob }) => blob === null) ? "lastFiles" : undefined,
        );
        return yield* await made("/git/commits", { message, tree, parents: [head.commit] });
      }),

    /**
     * Has the branch go on from `head` to `commit`, never by force; `moved`
     * when it is not at `head` any more. `unsure` when GitHub did not answer
     * and the branch is still where it was: it may yet take it.
     */
    advance: async (head: Head, commit: string): Asked<"done" | "moved"> => {
      const answered = await ask("PATCH", `/git/refs/heads/${inUrl(branch)}`, {
        sha: commit,
        force: false,
      });
      if (answered._tag === "Ok" && answered.value.status === 200) return ok("done");
      if (answered._tag === "Err" && answered.error.problem !== "unreachable") return answered;
      // A 422 both for a branch that went on and for one with rules against this: where it is tells.
      const now = await at();
      if (now._tag === "Ok" && now.value === commit) return ok("done");
      if (answered._tag === "Err") return no("unsure");
      if (now._tag === "Err") return now;
      if (now.value !== head.commit) return ok("moved");
      return no(isOutOfReach(answered.value) ? "noWriting" : "protected");
    },
  };
};
export type GitHubBranch = ReturnType<typeof gitHubBranch>;
