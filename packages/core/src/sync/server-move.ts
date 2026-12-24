// What a move on a Kushi server does to links (ADR 0009, ADR 0011): the plan
// the server rewrites links with, and which notes it needs to look at. The
// in-memory server and the Worker both plan with these, and a client that
// redoes a rewrite on a note it has not sent yet plans the same way from the
// change log, so all three rewrite alike.
import { namesUnreadably } from "../core/canvas/index.ts";
import { filesAfterMoves, vaultFilesOfPaths } from "../core/links/index.ts";
import { isNote, isWithin, movedAlong, type NotePath } from "../core/vault/index.ts";
import { linkNameOf, type MovePlan, type NoteRewrite, rewriteLinks } from "../editor/core/index.ts";
import { decodeUtf8, encodeUtf8 } from "../lib/utf8/index.ts";
import type { SizeLimits } from "./limits.ts";

/**
 * The plan for moving the file or folder at `from` to `to` in a vault
 * whose files are `files` (every file's path, before the move): every file
 * at or inside `from`, old path to new, and the files before and after.
 */
export const planServerMove = (
  files: readonly NotePath[],
  from: NotePath,
  to: NotePath,
): MovePlan => {
  const moves = new Map(
    files.filter((path) => isWithin(path, from)).map((path) => [path, movedAlong(path, from, to)]),
  );
  const before = vaultFilesOfPaths(files);
  return { before, after: filesAfterMoves(before, moves), moves };
};

/**
 * The names (`linkNameOf`) a note's links must have one of for `plan` to
 * change them, unless the note itself moves: the names of the files that
 * move, before and after.
 */
export const namesAMoveChanges = (plan: MovePlan): Set<string> =>
  new Set([...plan.moves].flatMap(([from, to]) => [linkNameOf(from), linkNameOf(to)]));

/** The notes that move in `plan`, by their path before the move. */
export const notesMovedBy = (plan: MovePlan): NotePath[] => [...plan.moves.keys()].filter(isNote);

/**
 * How many bytes of canvases (白板) over a note's limit a move reads to
 * rewrite them, 3 MB: the vault's object holds them in its memory, and what
 * they become. Drawn by hand none is near that large.
 */
export const largeCanvasLimit = (limits: SizeLimits): number => limits.note * 2;

/**
 * A canvas as a move finds it: its text; its bytes, when they are not UTF-8;
 * or neither, when they cannot be had or are too large.
 */
export type CanvasToCheck = {
  readonly path: NotePath;
  readonly content: string | Uint8Array | undefined;
};

/** `content`, a canvas's bytes, for `rewriteCanvases`. */
export const canvasContent = (content: Uint8Array<ArrayBuffer>): string | Uint8Array => {
  const text = decodeUtf8(content);
  return text._tag === "Ok" ? text.value : content;
};

/** `bytes`, a character for each, so that one is searched for in another as text is. */
const byteText = (bytes: Uint8Array): string => {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x2000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x2000));
  return text;
};

/** `mayNameMoved` of a canvas that is not UTF-8. */
const mayNameMovedInBytes = (content: Uint8Array, { moves }: MovePlan): boolean => {
  const text = byteText(content);
  return [...moves.keys()].some((path) => text.includes(byteText(encodeUtf8(path))));
};

/**
 * The canvases of `canvases` that show a file `plan` moves, rewritten to show
 * it where it goes; and those that may show one but cannot be rewritten, at
 * their paths after the move. Each is looked at as it is asked for, so they
 * need not be in memory together.
 */
export const rewriteCanvases = (
  plan: MovePlan,
  canvases: Iterable<CanvasToCheck>,
): { readonly rewrites: NoteRewrite[]; readonly notRewritten: NotePath[] } => {
  const rewrites: NoteRewrite[] = [];
  const notRewritten: NotePath[] = [];
  for (const { path, content } of canvases) {
    const rewritten =
      typeof content === "string" ? rewriteLinks(plan, [{ path, text: content }]) : [];
    rewrites.push(...rewritten);
    if (rewritten.length > 0) continue;
    const isLeft =
      content === undefined ||
      (typeof content === "string"
        ? namesUnreadably(content, plan)
        : mayNameMovedInBytes(content, plan));
    if (isLeft) notRewritten.push(plan.moves.get(path) ?? path);
  }
  return { rewrites, notRewritten };
};
