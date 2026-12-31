import {
  compareNames,
  isNote,
  isDotEntry,
  isInDotEntry,
  matchKey,
  nameOf,
  type NotePath,
  type VaultEntry,
  withoutNoteExtension,
} from "../vault/index.ts";
import { buildLinkIndex, type LinkedFiles, type LinkIndex } from "./link-resolve.ts";
import { countNames } from "./link-text.ts";
import { buildMatchIndex, type MatchIndex } from "./match-index.ts";
import { searchKey } from "./search-key.ts";

/**
 * Where a name a file can be found by comes from: its file name, or the title
 * of the task whose main note (主筆記) it is, or its own property `title`.
 */
export type LinkNameSource = "fileName" | "taskTitle" | "noteTitle";

/** A name a file can be found and linked by, as shown in the link suggestions. */
export type LinkName = {
  readonly text: string;
  readonly source: LinkNameSource;
  /** `text` as matched, worked out once per listing rather than on each key. */
  readonly key: string;
  /** `text` as searched (`searchKey`), worked out once per listing. */
  readonly searchKey: string;
};

/** A file a link can point to, with every name it can be found by. */
export type LinkTarget = {
  readonly path: NotePath;
  readonly names: readonly LinkName[];
  /** `path` as matched (a note's without `.md`), worked out once per listing. */
  readonly pathKey: string;
  /** `path` as searched (`searchKey`, a note's without `.md`), worked out once per listing. */
  readonly pathSearchKey: string;
  /** When its content was last modified, in milliseconds since the epoch, as listed; undefined when not known. */
  readonly modifiedAt: number | undefined;
};

/**
 * Every file of a listed vault, flat, as the link suggestions and link text
 * read it: built once each time the vault is listed (ADR 0006), so typing
 * only ever searches memory.
 */
export type VaultFiles = {
  /** Every file, dot entries and what is in dot folders left out, names in natural order. */
  readonly targets: readonly LinkTarget[];
  /** `targets` indexed for a search, built with the listing so the first key typed after `[[` does not wait for it. */
  readonly matchIndex: MatchIndex;
  /** How many files have each name, which tells when a link needs the whole path. */
  readonly nameCounts: ReadonlyMap<string, number>;
  /** Every file by its path and its name, which a link is resolved against. */
  readonly linkIndex: LinkIndex;
};

const linkNameOf = (text: string, source: LinkNameSource): LinkName => ({
  text,
  source,
  key: matchKey(text),
  searchKey: searchKey(text),
});

const targetAt = (path: NotePath, modifiedAt?: number): LinkTarget => ({
  path,
  names: [linkNameOf(withoutNoteExtension(nameOf(path)), "fileName")],
  pathKey: matchKey(withoutNoteExtension(path)),
  pathSearchKey: searchKey(withoutNoteExtension(path)),
  modifiedAt,
});

const filesIn = (entries: readonly VaultEntry[]): LinkTarget[] =>
  entries.flatMap((entry): LinkTarget[] => {
    if (isDotEntry(entry.name)) return [];
    if (entry.kind === "folder") return filesIn(entry.children);
    return [targetAt(entry.path, entry.modifiedAt)];
  });

const firstName = (target: LinkTarget): string => target.names[0]?.text ?? "";

const byName = (a: LinkTarget, b: LinkTarget): number =>
  compareNames(firstName(a), firstName(b)) || compareNames(a.path, b.path);

const filesOfTargets = (targets: readonly LinkTarget[]): VaultFiles => {
  const sorted = targets.toSorted(byName);
  return {
    targets: sorted,
    matchIndex: buildMatchIndex(sorted),
    nameCounts: countNames(sorted),
    linkIndex: buildLinkIndex(sorted),
  };
};

/** The files of a vault from its listed tree (`Vault.listTree`). */
export const vaultFilesOf = (tree: readonly VaultEntry[]): VaultFiles =>
  filesOfTargets(filesIn(tree));

/**
 * The files of a vault from the paths of its files, as a server lists
 * them: what is in a dot folder, or is a dot file, is left out, as
 * `vaultFilesOf` leaves it out of a tree.
 */
export const vaultFilesOfPaths = (paths: readonly NotePath[]): VaultFiles =>
  filesOfTargets(paths.filter((path) => !isInDotEntry(path)).map((path) => targetAt(path)));

/** The files at `paths` as `vaultFilesOfPaths` has them, only to resolve links against: quick for a large vault too. */
export const linkedFilesOfPaths = (paths: readonly NotePath[]): LinkedFiles => ({
  linkIndex: buildLinkIndex(paths.filter((path) => !isInDotEntry(path)).map((path) => ({ path }))),
});

/** What notes are called other than by their file names (筆記標題), each by its path. */
export type Titles = {
  /** Of the main notes (主筆記): their tasks' titles. */
  readonly tasks?: ReadonlyMap<NotePath, string>;
  /** Of other notes: their property `title`. */
  readonly notes?: ReadonlyMap<NotePath, string>;
};

const titleNameOf = (path: NotePath, { tasks, notes }: Titles): LinkName | undefined => {
  const task = tasks?.get(path);
  if (task !== undefined) return linkNameOf(task, "taskTitle");
  const title = notes?.get(path);
  return title === undefined ? undefined : linkNameOf(title, "noteTitle");
};

/**
 * `files` as they are searched and listed, each note that has a title by
 * that, and by its file name after it. Links resolve and are written as
 * before: a title is no name of a file.
 */
export const withTitles = (files: VaultFiles, titles: Titles): VaultFiles => {
  let isAny = false;
  const titled = files.targets.map((target) => {
    const name = titleNameOf(target.path, titles);
    if (name === undefined) return target;
    isAny = true;
    return { ...target, names: [name, ...target.names] };
  });
  if (!isAny) return files;
  const targets = titled.toSorted(byName);
  return { ...files, targets, matchIndex: buildMatchIndex(targets) };
};

/**
 * The files of a vault once each file `moves` names (old path → new path)
 * has moved, every other file where it was: what a link will resolve
 * against after a move, worked out before the move is made.
 */
export const filesAfterMoves = (
  files: VaultFiles,
  moves: ReadonlyMap<NotePath, NotePath>,
): VaultFiles =>
  filesOfTargets(
    files.targets.map((target) => {
      const moved = moves.get(target.path);
      return moved === undefined ? target : targetAt(moved, target.modifiedAt);
    }),
  );

/**
 * Whether a note in `files` is named exactly what was `typed`, as matched
 * (`matchKey`): a name alone against each note's name, a name with `/`
 * against its path from the top. Spaces around it and `.md` after it do
 * not count, nor does a title. The quick switcher offers to create a note only when none is.
 */
export const hasNoteNamed = (files: VaultFiles, typed: string): boolean => {
  const key = matchKey(withoutNoteExtension(typed.trim()));
  if (key === "") return false;
  const byPath = key.includes("/");
  return files.targets.some(
    (target) =>
      isNote(target.path) &&
      (byPath
        ? target.pathKey === key
        : target.names.some((name) => name.source === "fileName" && name.key === key)),
  );
};
