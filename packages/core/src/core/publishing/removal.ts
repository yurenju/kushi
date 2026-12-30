/**
 * What taking an article (文章) down (取消發布) takes out of the repo: all of its
 * folder, translations too. Where that is, the note says, and any synced device
 * or agent can write that, so a folder that may hold more than the one
 * article is left alone (ADR 0027).
 */
import type { PublishedFile } from "./changes.ts";

/** How many files may go with an article: it has at most 51 of Kushi's in each language. */
export const MAX_REMOVED = 500;

/** The folder that would go. */
export type Removal = {
  readonly folder: string;
  /** How many files are in it; 0 when it is not there. */
  readonly count: number;
  /** Those that Kushi is not known to have put there. */
  readonly others: readonly string[];
  /** Whether it is known what Kushi put there. */
  readonly known: boolean;
  /** Tells the folder as it is from every other way it could be: what is agreed to is this alone. "" for none. */
  readonly state: string;
};

export type RemovalPlan =
  | { readonly _tag: "Removal"; readonly about: Removal }
  /** These are, or look to be, of other articles. */
  | { readonly _tag: "OtherArticles"; readonly paths: readonly string[] }
  | { readonly _tag: "TooManyFiles" };

const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/"));

/**
 * What taking down the article at `to` takes away, from a folder with files
 * at `paths`, which `state` tells from any other. `article` is what is known of
 * it: with the day it was first published, Kushi made the folder for it alone.
 * `ofOthers` are the files of every other article Kushi knows of.
 */
export const removalOf = (of: {
  readonly to: string;
  readonly paths: readonly string[];
  readonly state: string;
  readonly article: {
    readonly files?: readonly PublishedFile[] | undefined;
    readonly day?: string;
  };
  readonly ofOthers: readonly string[];
}): RemovalPlan => {
  const { to, paths, state, article } = of;
  const folder = folderOf(to);
  const name = to.slice(folder.length + 1);
  const [stem = "", extension = ""] = /^(.+?)(\.[^.]*)$/.exec(name)?.slice(1) ?? [name];
  const ofOthers = new Set(of.ofOthers);
  const isAnothers = (path: string): boolean => {
    if (path === to) return false;
    const inside = path.slice(folder.length + 1);
    if (ofOthers.has(path) || inside.endsWith(`/${name}`)) return true;
    if (article.day !== undefined) return false;
    // Only the note says that this is an article's folder: it has to look like one.
    return inside.includes("/")
      ? !inside.startsWith("assets/")
      : inside.endsWith(extension) && !inside.startsWith(`${stem}.`);
  };
  const another = paths.filter(isAnothers);
  if (another.length > 0) return { _tag: "OtherArticles", paths: another };
  if (paths.length > MAX_REMOVED) return { _tag: "TooManyFiles" };
  const ours = new Set(article.files?.map(({ path }) => path));
  return {
    _tag: "Removal",
    about: {
      folder,
      count: paths.length,
      others: paths.filter((path) => !ours.has(path)),
      known: article.files !== undefined,
      state,
    },
  };
};
