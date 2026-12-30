import { isMainNoteName } from "../tasks/linked-folder.ts";
import { folderOf, nameOf, type NotePath, withoutNoteExtension } from "../vault/index.ts";
import type { LinkTarget, VaultFiles } from "./vault-files.ts";

/** Obsidian tells file names apart without regard to case. */
const nameKey = (path: NotePath): string => nameOf(path).toLowerCase();

/** How many of `targets` have each name, as `sharesName` tells them apart; counted once per listing (`vaultFilesOf`). */
export const countNames = (targets: readonly LinkTarget[]): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>();
  for (const { path } of targets) {
    const key = nameKey(path);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

/** Whether some other file of `files` has the same name as the file at `path`. */
export const sharesName = (files: VaultFiles, path: NotePath): boolean =>
  (files.nameCounts.get(nameKey(path)) ?? 0) > 1;

/**
 * What goes between `[[` and `]]` to link to the file at `path`, as
 * Obsidian writes it by default ("shortest path when possible"): the name
 * alone when no other file of `files` has it, otherwise the whole path from
 * the vault's root. A README in a folder always has the whole path: every
 * folder may have one, a main note (主筆記), so its name alone would point to
 * another before long (ADR 0023). A note is written without `.md`, other
 * files with their extension.
 */
export const linkTextOf = (files: VaultFiles, path: NotePath): string => {
  const name = nameOf(path);
  const isReadme = folderOf(path) !== undefined && isMainNoteName(name);
  return withoutNoteExtension(isReadme || sharesName(files, path) ? path : name);
};

/**
 * `linkTextOf` for a file at `path` that `files` does not have yet, or not
 * for sure; `others` are more it may share its name with, as those stored
 * along with it. No note.
 */
export const linkTextToComing = (
  files: VaultFiles | undefined,
  others: readonly NotePath[],
  path: NotePath,
): string => {
  const listed = files?.linkIndex.byPath.get(path.toLowerCase()) === undefined ? 0 : 1;
  const shared =
    // Not listed yet, the vault may have any name.
    files === undefined ||
    (files.nameCounts.get(nameKey(path)) ?? 0) > listed ||
    others.some((other) => other !== path && nameKey(other) === nameKey(path));
  return shared ? path : nameOf(path);
};
