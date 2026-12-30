/**
 * What putting an article (文章) into the repo changes there, and what stands
 * in its way: the files of others, and those of its own that are not as Kushi
 * left them. The server goes by this before it writes anything (ADR 0027).
 */
import { sha256Hex } from "../../lib/sha256/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";

/** A file of an article as it was last sent: where, and its blob's hash in git. */
export type PublishedFile = {
  readonly path: string;
  readonly blob: string;
  /** Of an image: the SHA-256 the vault knows it by; left out while nobody worked it out. */
  readonly hash?: string;
};

/** What git takes the hash of (SHA-1) for a file with this `text`: its blob. */
export const asGitBlob = (text: string): Uint8Array<ArrayBuffer> => {
  const content = encodeUtf8(text);
  return encodeUtf8(`blob ${content.byteLength}\0${text}`);
};

/** How an article in the repo is not as Kushi left it (在別的地方被改過). */
export type ChangedElsewhere = {
  /** What is not: the article, its images, or both. */
  readonly paths: readonly string[];
  /** The article's own file is not there. */
  readonly gone: boolean;
  /** Whether it is known what Kushi last sent; not for one sent to another repo, say. */
  readonly known: boolean;
  /** Tells this from every other way it could be: what is agreed to is this alone. */
  readonly state: string;
};

export type RepoChanges =
  | {
      readonly _tag: "Changes";
      readonly write: readonly string[];
      readonly remove: readonly string[];
    }
  /** Where these would go is a file that is not Kushi's, or a folder. */
  | { readonly _tag: "Occupied"; readonly paths: readonly string[] }
  | { readonly _tag: "ChangedElsewhere"; readonly about: ChangedElsewhere };

/**
 * What sending `files`, the article's own first, changes in a repo that has
 * the blob `there` gives at a path: undefined for nothing, "" for no file.
 * `last` is what was sent before; undefined for the first time. Its `files`
 * are undefined where that is not known. `agreed` is the state the person agreed
 * to write over.
 */
export const repoChanges = (of: {
  readonly files: readonly { readonly path: string; readonly blob: string | undefined }[];
  readonly last: { readonly files?: readonly PublishedFile[] | undefined } | undefined;
  readonly there: (path: string) => string | undefined;
  readonly agreed?: string | undefined;
}): RepoChanges => {
  const { files, last, there } = of;
  const article = files[0]?.path ?? "";
  const known = last?.files;
  const sent = new Map(known?.map(({ path, blob }) => [path, blob]));
  const write: string[] = [];
  const occupied: string[] = [];
  const changed: string[] = [];
  for (const { path, blob } of files) {
    const now = there(path);
    // For the first time, the article's own place has to be free whatever is there.
    if (now !== undefined && now === blob && (last !== undefined || path !== article)) continue;
    const isOurs = sent.has(path) || (last !== undefined && known === undefined);
    if (now === "" || (now !== undefined && !isOurs)) occupied.push(path);
    write.push(path);
    if (isOurs && now !== sent.get(path)) changed.push(path);
  }
  // Not known to have been anywhere, the article is missed all the same.
  if (last !== undefined && there(article) === undefined && !changed.includes(article)) {
    changed.unshift(article);
  }
  const goes = [...sent].filter(([path]) => !files.some((file) => file.path === path));
  const remove = goes.filter(([path]) => (there(path) ?? "") !== "");
  changed.push(...remove.flatMap(([path, blob]) => (there(path) === blob ? [] : [path])));
  if (occupied.length > 0) return { _tag: "Occupied", paths: occupied };
  const state = sha256Hex(
    encodeUtf8(
      JSON.stringify([known !== undefined, changed.map((path) => [path, there(path) ?? null])]),
    ),
  );
  if (changed.length > 0 && state !== of.agreed) {
    const about = {
      paths: changed,
      gone: there(article) === undefined,
      known: known !== undefined,
    };
    return { _tag: "ChangedElsewhere", about: { ...about, state } };
  }
  return { _tag: "Changes", write, remove: remove.map(([path]) => path) };
};
