/** The files of the vault a canvas (白板) names, and where they go when files move. */
import type { VaultFiles } from "../links/index.ts";
import { decodeUtf8Loosely } from "../../lib/utf8/index.ts";
import { folderOf, isWithin, nfc, type NotePath } from "../vault/index.ts";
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
 * As `movedToBy`, for a move made elsewhere: of the file or the folder
 * `from`, to `to`. `files` are the vault's as last listed, to find a path
 * spelled in another case.
 */
export const movedToElsewhere =
  (from: NotePath, to: NotePath, files: VaultFiles | undefined): MovedTo =>
  (file) => {
    if (isWithin(file, from)) return to + file.slice(from.length);
    const found = files && vaultFileAt(files, file);
    if (found === undefined || !isWithin(found, from)) return undefined;
    // Of two whose paths differ only in case, the one spelled as written is meant.
    if (files?.targets.some(({ path }) => path === file) === true) return undefined;
    return to + found.slice(from.length);
  };

/** What JSON's escapes of one letter stand for, those of a line and the like as a space: no path has one. */
const unescaped = (_: string, hex: string | undefined, letter: string): string => {
  if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
  return "bfnrt".includes(letter) ? " " : letter;
};

/** `text` with paths in it written one way only, as far as `vaultFileAt` takes them for the same. */
const comparable = (text: string): string => nfc(text).toLowerCase();

/**
 * What text that names a file of `moves` holds: the folder they all move
 * from, or, when they share none, one of their paths. A folder of thousands
 * is one search, though a path in it no file is at is taken for one of them.
 */
const placesOf = (moves: FilesMoving["moves"]): readonly string[] => {
  const paths = [...moves.keys()];
  const [first, ...others] = paths;
  if (first === undefined || others.length === 0) return paths;
  let folder = folderOf(first);
  for (const path of others) {
    while (folder !== undefined && !path.startsWith(`${folder}/`)) folder = folderOf(folder);
  }
  return folder === undefined ? paths : [`${folder}/`];
};

/**
 * Whether `content`, a `.canvas` file's text, or its bytes when they are not
 * UTF-8, cannot be read as a canvas and may name one of the files that move:
 * it holds the path of one, however it is spelled (`vaultFileAt`) or escaped.
 * Its paths stay as they are, which whoever moves the files should be told of.
 */
export const namesUnreadably = (content: string | Uint8Array, { moves }: FilesMoving): boolean => {
  if (typeof content === "string" && parseCanvas(content)._tag === "Ok") return false;
  const text = typeof content === "string" ? content : decodeUtf8Loosely(content);
  const written = comparable(
    text.includes("\\") ? text.replaceAll(/\\(?:u([\da-f]{4})|(.))/giu, unescaped) : text,
  );
  return placesOf(moves).some((place) => written.includes(comparable(place)));
};

/** `text`, a `.canvas` file's, naming the files that move where they go (`canvasTextAfterMove`). */
export const canvasAfterMove = (text: string, moving: FilesMoving): string =>
  canvasTextAfterMove(text, movedToBy(moving));
