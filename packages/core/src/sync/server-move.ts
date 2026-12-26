// What a move on a Kushi server does to links (ADR 0009, ADR 0011), and to
// the tasks and settings that name folders or link to files (ADR 0023): the plan
// the server rewrites links with, and which notes it needs to look at. The
// in-memory server and the Worker both plan with these, and a client that
// redoes a rewrite on a note it has not sent yet plans the same way from the
// change log, so all three rewrite alike.
import { namesUnreadably, parseCanvas } from "../core/canvas/index.ts";
import {
  filesAfterMoves,
  markdownDestinationPath,
  vaultFilesOfPaths,
} from "../core/links/index.ts";
import {
  followMoves,
  parseSettingsFile,
  settingsPath,
  writeSettingsFile,
} from "../core/settings/index.ts";
import {
  parseTasksFile,
  redescribed,
  type TasksFile,
  tasksAfterMove,
  taskStorePath,
  writeTasksFile,
} from "../core/tasks/index.ts";
import { isNote, isWithin, movedAlong, nfc, type NotePath } from "../core/vault/index.ts";
import {
  descriptionAfterMove,
  linkNameOf,
  type MovePlan,
  type NoteRewrite,
  rewriteLinks,
} from "../editor/core/index.ts";
import { unescapedJson } from "../lib/json/index.ts";
import { decodeUtf8, decodeUtf8Loosely, encodeUtf8 } from "../lib/utf8/index.ts";
import type { SizeLimits } from "./limits.ts";
import type { DescriptionsMoved } from "./protocol.ts";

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
 * As `planServerMove`, for a move made elsewhere: `files` are the vault's as
 * last listed, before it or after.
 */
export const planMoveElsewhere = (
  files: readonly NotePath[],
  from: NotePath,
  to: NotePath,
): MovePlan =>
  planServerMove(
    files.some((path) => isWithin(path, from))
      ? files
      : files.map((path) => (isWithin(path, to) ? movedAlong(path, to, from) : path)),
    from,
    to,
  );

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
 * How many bytes of canvases (白板) not kept as text (`isKeptAsText`) one
 * move reads to rewrite them, 3 MB in all: the vault's object holds them in
 * its memory, and what they become. Drawn by hand none is near that large.
 */
const largeCanvasLimit = (limits: SizeLimits): number => limits.note * 2;

/**
 * Tells which of the canvases not kept as text a move reads, asked for each
 * in the order of `byPath`, once for the same content: whether one of `size`
 * bytes still fits beside those before it (`largeCanvasLimit`). A move
 * cannot rewrite one that does not.
 */
export const roomForCanvases = (limits: SizeLimits): ((size: number) => boolean) => {
  let left = largeCanvasLimit(limits);
  return (size) => {
    if (size > left) return false;
    left -= size;
    return true;
  };
};

/** Orders files by path, the same on every server. */
export const byPath = (one: { readonly path: string }, other: { readonly path: string }): number =>
  one.path < other.path ? -1 : Number(one.path > other.path);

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

/** A link as a text that cannot be read may hold one: what it names its file by. */
const LINK_IN_BROKEN = /\[\[([^\]|#\\]+)|\]\((?:<([^>#"]+)|((?:[^()\s#"]|\([^()\s#"]*\))+))/g;

/**
 * Whether `text`, a canvas's or a tasks file's that cannot be read, may hold a link that
 * `plan` changes: one named as a file that moves. Undefined for a text that
 * cannot be had, which may.
 */
const mayLinkToMoved = (text: string | undefined, plan: MovePlan): boolean => {
  if (text === undefined) return true;
  const names = new Set([...namesAMoveChanges(plan)].map(nfc));
  return [...unescapedJson(text).matchAll(LINK_IN_BROKEN)].some(([, wiki, wrapped, plain = ""]) =>
    names.has(nfc(linkNameOf(wiki ?? markdownDestinationPath(wrapped ?? plain)))),
  );
};

/** Whether `content`, a canvas's, cannot be read as one and may hold a link that `plan` changes. */
const linksUnreadably = (content: string | Uint8Array, plan: MovePlan): boolean =>
  typeof content === "string"
    ? parseCanvas(content)._tag === "Err" && mayLinkToMoved(content, plan)
    : mayLinkToMoved(decodeUtf8Loosely(content), plan);

/**
 * The canvases of `canvases` that show or link to a file `plan` moves, rewritten to do so
 * where it goes; and those that may show one but cannot be rewritten, at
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
    if (content === undefined || namesUnreadably(content, plan) || linksUnreadably(content, plan))
      notRewritten.push(plan.moves.get(path) ?? path);
  }
  return { rewrites, notRewritten };
};

/** When a move is made, by which client when an agent makes it, and where the IDs of its changes come from. */
export type MoveStamp = Parameters<typeof tasksAfterMove>[2];

/**
 * Whether a tasks file that cannot be changed, not to be read or of a newer
 * Kushi, may have descriptions whose links `plan` changes.
 */
export const leavesDescriptions = (text: string | undefined, plan: MovePlan): boolean => {
  const read = text === undefined ? undefined : parseTasksFile(text);
  const file =
    read?._tag === "Ok"
      ? read.value
      : read?.error._tag === "NewerTasksFile"
        ? read.error.file
        : undefined;
  return (
    file?.tasks.some(
      ({ description }) => descriptionAfterMove(plan, description) !== description,
    ) ?? mayLinkToMoved(text, plan)
  );
};

/** What a move makes of a file that says where things are. */
export type Followed = {
  /** What its text becomes; undefined when it stays as it is. */
  readonly text?: string | undefined;
  /** What became of the links in tasks' descriptions, in the tasks file, when one had to change. */
  readonly descriptions?: DescriptionsMoved;
};

/** A file that says where things are, and what becomes of it: `text` is undefined when it cannot be had, or is not UTF-8. */
export type FollowingFile = {
  readonly path: NotePath;
  readonly after: (text: string | undefined) => Followed;
};

/** `descriptions` when they could not be written after all. */
export const descriptionsNotWritten = (
  descriptions: DescriptionsMoved | undefined,
): DescriptionsMoved | undefined => descriptions && { rewritten: 0, left: true };

/**
 * The files that follow `plan`, the move of `from` to `to`, but one that
 * moves itself: the settings, and the tasks, by the folders they are linked
 * to when a folder moves, and by the links in their descriptions. One that cannot
 * be read, is from a newer Kushi, or would be over a note's size stays as it is.
 */
export const filesFollowing = (
  {
    from,
    to,
    isFolder,
    plan,
  }: {
    readonly from: NotePath;
    readonly to: NotePath;
    readonly isFolder: boolean;
    readonly plan: MovePlan;
  },
  stamp: MoveStamp,
  limits: SizeLimits,
): readonly FollowingFile[] => {
  const moved = new Map([[from, to]]);
  const within = (text: string) => (encodeUtf8(text).byteLength <= limits.note ? text : undefined);
  const settings: FollowingFile = {
    path: settingsPath,
    after: (text) => {
      const read = text === undefined ? undefined : parseSettingsFile(text);
      if (read?._tag !== "Ok") return {};
      const file = followMoves(read.value, moved, stamp.at);
      return file === read.value ? {} : { text: within(writeSettingsFile(file)) };
    },
  };
  const tasks: FollowingFile = {
    path: taskStorePath,
    after: (text) => {
      const read = text === undefined ? undefined : parseTasksFile(text);
      if (read?._tag !== "Ok") {
        return leavesDescriptions(text, plan) ? { descriptions: { rewritten: 0, left: true } } : {};
      }
      const folders = isFolder ? moved : new Map<NotePath, NotePath>();
      const written = (file: TasksFile) =>
        file === read.value ? undefined : within(writeTasksFile(file));
      const relinked = (description: string) => descriptionAfterMove(plan, description);
      const file = tasksAfterMove(read.value, folders, stamp, { relinked });
      const rewritten = redescribed(read.value, file).length;
      if (rewritten === 0) return { text: written(file) };
      const whole = written(file);
      return whole === undefined
        ? // Too large with the new links, the folders may still fit.
          {
            text: written(tasksAfterMove(read.value, folders, stamp)),
            descriptions: { rewritten: 0, left: true },
          }
        : { text: whole, descriptions: { rewritten, left: false } };
    },
  };
  return [settings, tasks].filter(({ path }) => !isWithin(path, from));
};
