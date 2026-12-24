/** The files of the vault a canvas (白板) names, and where they go when files move. */
import type { VaultFiles } from "../links/index.ts";
import { nfc, type NotePath } from "../vault/index.ts";
import { parseCanvas } from "./canvas-file.ts";
import { canvasTextAfterMove, type MovedTo } from "./canvas-document.ts";

/** The file a canvas writes as `file`, a path from the vault's root, found as a link finds it: case aside. */
export const vaultFileAt = (files: VaultFiles, file: string): NotePath | undefined =>
  files.linkIndex.byPath.get(file.toLowerCase()) ??
  files.linkIndex.byPath.get(nfc(file).toLowerCase());

/** Files moving: the vault's files before, and each that moves, old path to new: one file, or all of a folder's. */
export type FilesMoving = {
  readonly before: VaultFiles;
  readonly moves: ReadonlyMap<NotePath, NotePath>;
};

/**
 * Where what a canvas names goes: each file a card shows the way the canvas
 * finds it (`vaultFileAt`), when that one moves. A path no file was at stays
 * as it is.
 */
export const movedToBy = ({ before, moves }: FilesMoving): MovedTo => {
  // Of two files whose paths differ only in case, the one spelled as written is meant.
  const exact = new Map<string, string>(moves);
  return (file) => {
    const moved = exact.get(file);
    if (moved !== undefined) return moved;
    const found = vaultFileAt(before, file);
    const to = found === undefined ? undefined : moves.get(found);
    if (to === undefined || before.targets.some(({ path }) => path === file)) return undefined;
    return to;
  };
};

/**
 * Whether `text`, a `.canvas` file's, cannot be read as a canvas and may name
 * one of the files that move: it holds the path of one. Its paths stay as
 * they are, which whoever moves the files should be told of.
 */
export const namesUnreadably = (text: string, moving: FilesMoving): boolean =>
  parseCanvas(text)._tag === "Err" && [...moving.moves.keys()].some((path) => text.includes(path));

/** `text`, a `.canvas` file's, naming the files that move where they go (`canvasTextAfterMove`). */
export const canvasAfterMove = (text: string, moving: FilesMoving): string =>
  canvasTextAfterMove(text, movedToBy(moving));
