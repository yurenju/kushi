// A stand-in for GitHub in the server's tests: one repo behind the REST
// endpoints Kushi calls, answering as GitHub's documentation says they do.
// Everything in it is made up.
import { vi } from "vitest";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";

/** What becomes of a request: answered like this instead; never there; done, its answer lost on the way; or that, but done only once `arrive` is called. */
export type Trouble = Refusal | "unreachable" | "lost" | "late";
type Refusal = {
  readonly status: number;
  readonly message: string;
  readonly headers?: Record<string, string>;
};

export const BAD_CREDENTIALS: Refusal = { status: 401, message: "Bad credentials" };
export const RATE_LIMITED: Refusal = {
  status: 403,
  message: "API rate limit exceeded for user ID 1.",
  headers: { "x-ratelimit-remaining": "0" },
};
export const PROTECTED: Refusal = {
  status: 422,
  message: "Repository rule violations found\n\nChanges must be made through a pull request.\n\n",
};

/** The tree of no files at all, as git has it everywhere. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const NOT_FOUND: Refusal = { status: 404, message: "Not Found" };
const OUT_OF_REACH: Refusal = {
  status: 403,
  message: "Resource not accessible by personal access token",
};

/** Of the bodies given in pieces: how large each was, and its largest piece; and how many came at the same time. */
type Watched = { bodies: { total: number; largest: number }[]; mostAtOnce: number };

type Commit = {
  readonly message: string;
  readonly parent: string | undefined;
  readonly tree: string;
};

const sha1 = async (content: Uint8Array<ArrayBuffer>): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-1", content);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};
const bytesOf = (content: string | Uint8Array): Uint8Array =>
  typeof content === "string" ? encodeUtf8(content) : content;
/** The hash git gives `content`. */
export const blobOf = (content: string | Uint8Array): Promise<string> => {
  const bytes = bytesOf(content);
  const head = encodeUtf8(`blob ${bytes.byteLength}\0`);
  const whole = new Uint8Array(head.length + bytes.length);
  whole.set(head);
  whole.set(bytes, head.length);
  return sha1(whole);
};

const textAt = (raw: unknown, key: string): string => {
  const value = isRecord(raw) ? raw[key] : undefined;
  return typeof value === "string" ? value : "";
};

/** Puts a GitHub in place of the network, until the test's mocks are restored: `octo/blog`, with one commit on `main`. */
export const fakeGitHub = async () => {
  const calls: { readonly method: string; readonly path: string; readonly token: string }[] = [];
  const blobs = new Map<string, Uint8Array>();
  /** Each tree's files, whole: the path of each, and its blob. */
  const trees = new Map<string, ReadonlyMap<string, string>>();
  const commits = new Map<string, Commit>();
  const branches = new Map<string, string>();
  const troubles = new Map<string, Trouble>();
  let made = 0;
  let beforeMoving: (() => Promise<unknown>) | undefined;
  const late: (() => Promise<unknown>)[] = [];
  let watched: Watched | undefined;
  let atOnce = 0;
  const newSha = () => sha1(encodeUtf8(`object ${(made += 1)}`));

  const commit = async (
    files: ReadonlyMap<string, string>,
    message: string,
    parent: string | undefined,
  ): Promise<string> => {
    const [tree, sha] = [files.size === 0 ? EMPTY_TREE : await newSha(), await newSha()];
    trees.set(tree, files);
    commits.set(sha, { message, parent, tree });
    return sha;
  };
  const filesAt = (sha: string | undefined): ReadonlyMap<string, string> =>
    trees.get(commits.get(sha ?? "")?.tree ?? "") ?? new Map<string, string>();

  const github = {
    calls,
    /** The one token that works, and what it may do in the repo; the repo is public, so any may read. */
    token: "a-token",
    mayWrite: true,
    isPrivate: false,
    /** Whether it makes a tree without files: its documentation does not say. */
    takesEmpty: true,
    /** What git has a blob as, where that is no plain file: a link, say. */
    modes: new Map<string, string>(),
    expires: "2027-12-30 08:00:00 UTC",
    /** What becomes of a request, by its method and the start of its path in the repo: `PATCH /git/refs`. */
    troubles,
    /** The requests that were `late` get there. */
    arrive: async (): Promise<void> => {
      for (const act of late.splice(0)) await act();
    },
    /** Goes first when the branch is to be moved, once. */
    get beforeMoving() {
      return beforeMoving;
    },
    set beforeMoving(next: (() => Promise<unknown>) | undefined) {
      beforeMoving = next;
    },
    /** Goes first when an image is given, and when a tree is made, once. */
    before: new Map<"image" | "tree", () => Promise<unknown>>(),
    /** Has the bodies given in pieces taken slowly from now on, none kept whole, and tells of them. */
    watchBodies: () => {
      watched = { bodies: [], mostAtOnce: 0 };
      return watched;
    },
    /** Another branch, `name`, from where `main` is. */
    branch: (name: string): void => {
      branches.set(name, branches.get("main") ?? "");
    },
    /** Someone else commits `text` at `path`, or takes it away. */
    commitByOther: async (
      path: string,
      text: string | Uint8Array | undefined,
      branch = "main",
    ): Promise<void> => {
      const head = branches.get(branch);
      const files = new Map(filesAt(head));
      if (text === undefined) files.delete(path);
      else {
        const blob = await blobOf(text);
        blobs.set(blob, bytesOf(text));
        files.set(path, blob);
      }
      branches.set(branch, await commit(files, "By someone else", head));
    },
    /** What the branch has at `path`. */
    bytesAt: (path: string): Uint8Array | undefined =>
      blobs.get(filesAt(branches.get("main")).get(path) ?? ""),
    /** The same, as text. */
    fileAt: (path: string): string | undefined => {
      const bytes = github.bytesAt(path);
      return bytes && new TextDecoder().decode(bytes);
    },
    /** What the branch has at or below the folder `folder`. */
    pathsIn: (folder: string): string[] =>
      [...filesAt(branches.get("main")).keys()]
        .filter((path) => path.startsWith(`${folder}/`))
        .toSorted(),
    /** The messages of the branch's commits, the latest first. */
    messages: (): string[] => {
      const messages: string[] = [];
      for (let at = branches.get("main"); at !== undefined; at = commits.get(at)?.parent) {
        messages.push(commits.get(at)?.message ?? "");
      }
      return messages;
    },
  };
  branches.set("main", await commit(new Map(), "Start", undefined));
  await github.commitByOther("README.md", "一個 blog");

  /** Takes `body` piece by piece, keeping none: the hash is made up. */
  const takeWatched = async (body: ReadableStream<unknown>, on: Watched): Promise<string> => {
    atOnce += 1;
    on.mostAtOnce = Math.max(on.mostAtOnce, atOnce);
    const seen = { total: 0, largest: 0 };
    for await (const piece of body) {
      if (!(piece instanceof Uint8Array)) return panic("A body is made of bytes.");
      seen.total += piece.byteLength;
      seen.largest = Math.max(seen.largest, piece.byteLength);
    }
    on.bodies.push(seen);
    atOnce -= 1;
    const sha = await newSha();
    blobs.set(sha, new Uint8Array());
    return sha;
  };
  const once = async (what: "image" | "tree"): Promise<void> => {
    const act = github.before.get(what);
    github.before.delete(what);
    await act?.();
  };

  const trouble = (given: Refusal) =>
    Response.json(
      { message: given.message },
      { status: given.status, headers: given.headers ?? {} },
    );

  const make = async (what: string, body: unknown): Promise<Response> => {
    if (!github.mayWrite) return trouble(OUT_OF_REACH);
    const created = (sha: string) => Response.json({ sha }, { status: 201 });
    if (what === "/git/blobs") {
      const text = textAt(body, "content");
      const content =
        textAt(body, "encoding") === "base64" ? Uint8Array.fromBase64(text) : encodeUtf8(text);
      const sha = await blobOf(content);
      blobs.set(sha, content);
      return created(sha);
    }
    if (what === "/git/trees") {
      await once("tree");
      const base = textAt(body, "base_tree");
      if (base === EMPTY_TREE) return trouble(NOT_FOUND);
      const files = new Map(trees.get(base) ?? []);
      const entries = isRecord(body) && Array.isArray(body["tree"]) ? body["tree"] : [];
      for (const entry of entries) {
        const [path, sha] = [textAt(entry, "path"), textAt(entry, "sha")];
        if (isRecord(entry) && entry["sha"] === null) {
          // "Returns an error if you try to delete a file that does not exist."
          // Nor is one of another kind said to be taken away by a blob's entry.
          const isKind =
            textAt(entry, "mode") === (github.modes.get(files.get(path) ?? "") ?? "100644");
          if (!isKind || !files.delete(path))
            return trouble({ status: 422, message: "Invalid tree info" });
          continue;
        }
        if (!blobs.has(sha)) return trouble({ status: 422, message: "Invalid tree info" });
        // GitHub's documentation does not say what becomes of a file on the way: at worst it goes.
        for (const each of files.keys()) if (path.startsWith(`${each}/`)) files.delete(each);
        files.set(path, sha);
      }
      if (files.size === 0 && !github.takesEmpty)
        return trouble({ status: 422, message: "Invalid tree info" });
      const sha = files.size === 0 ? EMPTY_TREE : await newSha();
      trees.set(sha, files);
      return created(sha);
    }
    const sha = await newSha();
    const parents = isRecord(body) && Array.isArray(body["parents"]) ? body["parents"] : [];
    commits.set(sha, {
      message: textAt(body, "message"),
      parent: String(parents[0]),
      tree: textAt(body, "tree"),
    });
    return created(sha);
  };

  const move = async (branch: string, body: unknown): Promise<Response> => {
    const before = beforeMoving;
    beforeMoving = undefined;
    await before?.();
    if (!github.mayWrite) return trouble(OUT_OF_REACH);
    const sha = textAt(body, "sha");
    if (commits.get(sha)?.parent !== branches.get(branch)) {
      return trouble({ status: 422, message: "Update is not a fast forward" });
    }
    branches.set(branch, sha);
    return Response.json({ object: { sha } });
  };

  /** One level of the tree `sha`, or with `recursive` all: its files, and its folders, each a tree of its own. */
  const levelOf = async (sha: string, recursive: boolean): Promise<Response> => {
    const files = trees.get(sha);
    // One without files can be made, and is not there to be read.
    if (files === undefined || sha === EMPTY_TREE) return trouble(NOT_FOUND);
    const folders = new Map<string, Map<string, string>>();
    const tree: { path: string; mode: string; type: string; sha: string }[] = [];
    const modeOf = (blob: string) => github.modes.get(blob) ?? "100644";
    for (const [path, blob] of files) {
      const [name = "", ...below] = path.split("/");
      if (below.length === 0)
        tree.push({ path: name, mode: modeOf(blob), type: "blob", sha: blob });
      else {
        folders.set(
          name,
          (folders.get(name) ?? new Map<string, string>()).set(below.join("/"), blob),
        );
      }
    }
    for (const [name, inside] of folders) {
      // As in git, the same files make the same tree.
      const folder = await sha1(
        encodeUtf8(JSON.stringify([...inside].toSorted(([a], [b]) => (a < b ? -1 : 1)))),
      );
      trees.set(folder, inside);
      tree.push({ path: name, mode: "040000", type: "tree", sha: folder });
      if (!recursive) continue;
      const below: unknown = await (await levelOf(folder, true)).json();
      for (const each of isRecord(below) && Array.isArray(below["tree"]) ? below["tree"] : []) {
        const [type, mode, blob] = ["type", "mode", "sha"].map((key) => textAt(each, key));
        tree.push({
          path: `${name}/${textAt(each, "path")}`,
          mode: mode ?? "",
          type: type ?? "",
          sha: blob ?? "",
        });
      }
    }
    return Response.json({ sha, tree, truncated: false });
  };

  const read = async (path: string, query: URLSearchParams): Promise<Response> => {
    const branch = /^\/git\/ref\/heads\/(.+)$/.exec(path)?.[1];
    if (path === "") return Response.json({ full_name: "octo/blog", permissions: { push: true } });
    if (branch !== undefined) {
      const sha = branches.get(decodeURIComponent(branch));
      return sha === undefined ? trouble(NOT_FOUND) : Response.json({ object: { sha } });
    }
    const of = commits.get(/^\/git\/commits\/(\w+)$/.exec(path)?.[1] ?? "");
    if (of !== undefined) return Response.json({ tree: { sha: of.tree } });
    const tree = /^\/git\/trees\/(\w+)$/.exec(path)?.[1];
    if (tree !== undefined) return levelOf(tree, query.has("recursive"));
    if (path === "/commits") {
      const file = query.get("path") ?? "";
      const changed: { sha: string }[] = [];
      for (let sha = branches.get(query.get("sha") ?? ""); sha !== undefined;) {
        const parent = commits.get(sha)?.parent;
        if (filesAt(sha).get(file) !== filesAt(parent).get(file)) changed.push({ sha });
        sha = parent;
      }
      return Response.json(changed);
    }
    return trouble(NOT_FOUND);
  };

  const answer = async (
    method: string,
    url: URL,
    token: string,
    raw: unknown,
  ): Promise<Response> => {
    const [, repo = "", path = ""] = /^\/repos\/([^/]+\/[^/]+)(.*)$/.exec(url.pathname) ?? [];
    calls.push({ method, path, token });
    const found = [...troubles].find(([at]) => `${method} ${path}`.startsWith(at))?.[1];
    if (found === "unreachable") return Promise.reject(new TypeError("fetch failed"));
    if (found === "late") {
      late.push(() => answer(method, url, token, raw));
      return Promise.reject(new TypeError("no answer"));
    }
    if (found !== undefined && found !== "lost") return trouble(found);
    if (token !== github.token) return trouble(BAD_CREDENTIALS);
    const isSeen = repo.toLowerCase() === "octo/blog" && (!github.isPrivate || github.mayWrite);
    if (raw instanceof ReadableStream) {
      await once("image");
      if (watched !== undefined) {
        return Response.json({ sha: await takeWatched(raw, watched) }, { status: 201 });
      }
    }
    const text = raw instanceof ReadableStream ? await new Response(raw).text() : raw;
    const body: unknown = typeof text === "string" ? JSON.parse(text) : undefined;
    const response = !isSeen
      ? trouble(NOT_FOUND)
      : method === "GET"
        ? await read(path, url.searchParams)
        : method === "POST"
          ? await make(path, body)
          : await move(decodeURIComponent(path.replace("/git/refs/heads/", "")), body);
    if (found === "lost") return Promise.reject(new TypeError("connection lost"));
    if (github.expires !== "") {
      response.headers.set("github-authentication-token-expiration", github.expires);
    }
    return response;
  };

  const original = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://api.github.com") return original(input, init);
    if (init?.redirect !== "manual") panic("GitHub is asked without following it elsewhere.");
    const headers = new Headers(init.headers);
    if (!headers.has("User-Agent")) return new Response("No User-Agent", { status: 403 });
    const token = headers.get("Authorization")?.replace("Bearer ", "") ?? "";
    return answer(init.method ?? "GET", url, token, init.body);
  });
  return github;
};
export type FakeGitHub = Awaited<ReturnType<typeof fakeGitHub>>;
