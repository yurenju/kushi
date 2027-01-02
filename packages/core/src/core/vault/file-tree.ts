import {
  folderOf,
  foldersAbove,
  isWithin,
  movedAlong,
  nameOf,
  type NotePath,
} from "./note-path.ts";
import type { VaultEntry, VaultFile, VaultFolder } from "./vault.ts";

// `numeric` orders the numbers inside names by value: "2" before "10".
const collator = new Intl.Collator("zh-Hant", { numeric: true });

/** An order of names, as `Array.sort` takes it. */
export type CompareNames = (a: string, b: string) => number;

/**
 * Natural order of names: numbers inside names by value. The same whatever
 * the interface's language, for what has to come out the same everywhere:
 * which file a link means, on the server too. What shows names in order
 * passes the order of its own language (`visibleTree`).
 */
export const compareNames = (a: string, b: string): number => collator.compare(a, b);

const byKindThenName =
  (compare: CompareNames) =>
  (a: VaultEntry, b: VaultEntry): number =>
    a.kind === b.kind ? compare(a.name, b.name) : a.kind === "folder" ? -1 : 1;

/**
 * The tree as the file tree shows it: folders before files, names in
 * the order of `compare`, at every level. Dot entries never get here: the vault
 * leaves them out (see `Vault.listTree`).
 */
export const visibleTree = (
  entries: readonly VaultEntry[],
  compare: CompareNames = compareNames,
): readonly VaultEntry[] =>
  entries
    .map((entry) =>
      entry.kind === "folder"
        ? { ...entry, children: visibleTree(entry.children, compare) }
        : entry,
    )
    .toSorted(byKindThenName(compare));

/** `tree` without the file or folder at `path`; the folder it was in stays, even empty. */
export const withoutEntry = (tree: readonly VaultEntry[], path: NotePath): readonly VaultEntry[] =>
  tree
    .filter((entry) => entry.path !== path)
    .map((entry) =>
      entry.kind === "folder" && isWithin(path, entry.path)
        ? { ...entry, children: withoutEntry(entry.children, path) }
        : entry,
    );

/**
 * `tree` with the file or folder at `from` at `to`, everything in it along.
 * As it is when nothing is at `from`, something is at `to` already, or the
 * folder `to` is in is not there. In no particular order (`visibleTree`).
 */
export const withMoved = (
  tree: readonly VaultEntry[],
  from: NotePath,
  to: NotePath,
): readonly VaultEntry[] => {
  const entryAt = (path: NotePath) =>
    entriesIn(tree, folderOf(path)).find((entry) => entry.path === path);
  const moving = entryAt(from);
  const into = folderOf(to);
  const isThere = into === undefined || folderAt(tree, into) !== undefined;
  if (moving === undefined || !isThere || entryAt(to) !== undefined) return tree;
  const along = (entry: VaultEntry): VaultEntry => {
    const path = movedAlong(entry.path, from, to);
    const there = { path, name: nameOf(path) };
    return entry.kind === "folder"
      ? { ...entry, ...there, children: entry.children.map(along) }
      : { ...entry, ...there };
  };
  const placed = (entries: readonly VaultEntry[]): readonly VaultEntry[] =>
    entries.map((entry) => {
      if (entry.kind !== "folder" || !isWithin(to, entry.path)) return entry;
      const children = entry.path === into ? [...entry.children, along(moving)] : entry.children;
      return { ...entry, children: entry.path === into ? children : placed(children) };
    });
  const rest = withoutEntry(tree, from);
  return into === undefined ? [...rest, along(moving)] : placed(rest);
};

/**
 * `tree` with `file` in it, along with the folders it is in that are missing.
 * As it is when something is at its path already, or a file is in the place
 * of one of those. In no particular order (`visibleTree`).
 */
export const withAdded = (tree: readonly VaultEntry[], file: VaultFile): readonly VaultEntry[] => {
  const above = foldersAbove(file.path);
  const placed = (entries: readonly VaultEntry[], depth: number): readonly VaultEntry[] => {
    const path = above[depth];
    const there = entries.find((entry) => entry.path === (path ?? file.path));
    if (path === undefined) return there === undefined ? [...entries, file] : entries;
    if (there?.kind === "file") return entries;
    const children = placed(there?.children ?? [], depth + 1);
    const folder: VaultEntry = { kind: "folder", name: nameOf(path), path, ...there, children };
    return there === undefined
      ? [...entries, folder]
      : entries.map((entry) => (entry === there ? folder : entry));
  };
  return placed(tree, 0);
};

/** The folder at `path` in `tree`; undefined when no folder is there. */
export const folderAt = (tree: readonly VaultEntry[], path: NotePath): VaultFolder | undefined => {
  for (const entry of tree) {
    if (entry.kind !== "folder") continue;
    if (entry.path === path) return entry;
    if (path.startsWith(`${entry.path}/`)) return folderAt(entry.children, path);
  }
  return undefined;
};

/** What is in the folder at `folder` of `tree` (the top when undefined); nothing when no folder is there. */
export const entriesIn = (
  tree: readonly VaultEntry[],
  folder: NotePath | undefined,
): readonly VaultEntry[] =>
  folder === undefined ? tree : (folderAt(tree, folder)?.children ?? []);

/** The path of every folder in `entries`, at every level, in the tree's order: each before the folders in it. */
export const foldersIn = (entries: readonly VaultEntry[]): readonly NotePath[] =>
  entries.flatMap((entry) =>
    entry.kind === "folder" ? [entry.path, ...foldersIn(entry.children)] : [],
  );

/** Every file in `entries`, at every level, in the tree's order. */
export const filesIn = (entries: readonly VaultEntry[]): readonly VaultFile[] =>
  entries.flatMap((entry) => (entry.kind === "folder" ? filesIn(entry.children) : [entry]));
