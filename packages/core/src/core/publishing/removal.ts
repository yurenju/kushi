/**
 * What taking an article (文章) down (取消發布) takes out of the repo: all of its
 * folder, translations too. Where that is, the note says, and any synced device
 * or agent can write that, so a folder that may hold more than the one
 * article is left alone (ADR 0027).
 */
import { sha256Hex } from "../../lib/sha256/index.ts";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import type { PublishedFile } from "./changes.ts";

/** How many files may go with an article: it has at most 51 of Kushi's in each language. */
export const MAX_REMOVED = 500;

/** The folder that would go. */
export type Removal = {
  readonly folder: string;
  /** How many files go; 0 when the article is not in it any more, and nothing does. */
  readonly count: number;
  /** Those that Kushi is not known to have put there. */
  readonly others: readonly string[];
  /** Whether it is known what Kushi put there. */
  readonly known: boolean;
  /** Tells the folder, there and as it is, from every other: what is agreed to is this alone. */
  readonly state: string;
};

export type RemovalPlan =
  /** All of these go. */
  | { readonly _tag: "Removal"; readonly paths: readonly string[] }
  /** The person is to agree to this first. */
  | { readonly _tag: "Confirm"; readonly about: Removal }
  /** These are, or look to be, of other articles. */
  | { readonly _tag: "OtherArticles"; readonly paths: readonly string[] }
  | { readonly _tag: "TooManyFiles" };

/**
 * What taking down the article at `to` takes away from `branch` of `repo`,
 * where its folder has files at `paths`, which `tree` tells from any other.
 * With its own file gone, the rest is not known to be the article's, and stays.
 * `files` is what was last sent of it, undefined when that is not known; `ofOthers` are the
 * files of every other article Kushi knows of; `agreed` is the state the person agreed to lose.
 */
export const removalOf = (of: {
  readonly repo: string;
  readonly branch: string;
  readonly to: string;
  readonly paths: readonly string[];
  readonly tree: string;
  readonly files: readonly PublishedFile[] | undefined;
  readonly ofOthers: readonly string[];
  readonly agreed?: string | undefined;
}): RemovalPlan => {
  const { to, files, agreed } = of;
  const folder = to.slice(0, to.lastIndexOf("/"));
  const name = to.slice(folder.length + 1);
  const [stem = "", extension = ""] = /^(.+?)(\.[^.]*)$/.exec(name)?.slice(1) ?? [name];
  const paths = of.paths.includes(to) ? of.paths : [];
  const ofOthers = new Set(of.ofOthers);
  /** Only a path says that this is an article's folder: it has to look like one. */
  const isAnothers = (path: string): boolean => {
    if (path === to) return false;
    const inside = path.slice(folder.length + 1);
    if (ofOthers.has(path)) return true;
    return inside.includes("/")
      ? !inside.startsWith("assets/")
      : inside.endsWith(extension) && !inside.startsWith(`${stem}.`);
  };
  const another = paths.filter(isAnothers);
  if (another.length > 0) return { _tag: "OtherArticles", paths: another };
  if (paths.length > MAX_REMOVED) return { _tag: "TooManyFiles" };
  const place = sha256Hex(encodeUtf8(JSON.stringify([of.repo.toLowerCase(), of.branch, to])));
  const state = `${place} ${paths.length === 0 ? "" : of.tree}`;
  // Gone since it was agreed to is as good as taken down.
  const isAgreed = paths.length === 0 ? agreed?.startsWith(state) === true : agreed === state;
  if (isAgreed) return { _tag: "Removal", paths };
  const ours = new Set(files?.map(({ path }) => path));
  const others = paths.filter((path) => !ours.has(path));
  const about = { folder, count: paths.length, others, known: files !== undefined, state };
  return { _tag: "Confirm", about };
};
