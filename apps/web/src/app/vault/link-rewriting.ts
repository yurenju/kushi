/**
 * Moving files with the links to them rewritten (ADR 0009): every note and
 * canvas (白板) is
 * read, the files move, and each whose links the move changes is
 * written back with them pointing where they pointed before. Only
 * `readNote`, the move and `writeNote` are used, no transaction across
 * files, so the same steps work against a remote vault.
 */
import { filesAfterMoves, type VaultFiles } from "@kushi/core/core/links/index.ts";
import {
  canOpen,
  type CreateFolderError,
  isCanvas,
  type MoveError,
  type MoveFolderError,
  type NotePath,
  type PartlyMoved,
  type ReadNoteError,
  retryingChangedOutside,
  type Vault,
  type WriteNoteError,
} from "@kushi/core/core/vault/index.ts";
import {
  linkReplacements,
  type MovePlan,
  type Moves,
  rewriteLinks,
} from "@kushi/core/editor/core/index.ts";
import { type AsyncResult, err, gen, ok, type Result } from "@kushi/core/lib/result/index.ts";
import {
  type DescriptionsMoved,
  type ExtendedCapabilities,
  rewriteCanvases,
  type ServerMoveError,
} from "@kushi/core/sync/index.ts";
import type { FilesMoved, OpenFile } from "@kushi/core/workflows/open-files.ts";
import type { OpenNotes } from "./open-notes.ts";
import { type ReadNote, readNotes } from "./reading-notes.ts";

/** How far a move with its links rewritten is: reading the notes, then writing the rewrites. */
export type LinkProgress = {
  readonly stage: "reading" | "writing";
  readonly done: number;
  readonly total: number;
};

/** What moving files with their links rewritten needs. */
export type LinkedMove = {
  readonly vault: Vault;
  /** The vault's files before the move: the listing (ADR 0006). */
  readonly files: VaultFiles;
  /** Every file that moves, old path to new: one file, or all of a folder's. */
  readonly moves: Moves;
  /** Makes the move itself; a folder's may stop partway (PartlyMoved). */
  readonly move: () => AsyncResult<void, MoveFolderError>;
  /** The notes and canvases that may hold a link the move changes, where that is known; else every one is read. */
  readonly mayLink?: readonly NotePath[];
  /** Called as notes are read, then as their rewrites are written. */
  readonly onProgress: (progress: LinkProgress) => void;
  /** The notes and the canvas open on screen. */
  readonly open: Pick<OpenNotes, "get" | "canvasAt" | "fileAt">;
};

/** How many times a rewrite is written when the note keeps changing outside in between. */
const WRITE_TRIES = 3;

/** What writing a note's rewrite came to: written, or the move changed none of its links. */
type RewriteWritten = "Written" | "Unchanged";

/**
 * Writes the rewrite of `note` (read at its path before the move) to its
 * path after the move, only if it is still the version read. A note changed
 * outside meanwhile is read again and its links rewritten on what it holds
 * now, no conflict copy: the rewrite is mechanical and can be made again.
 */
const writeRewrite = (
  vault: Vault,
  plan: MovePlan,
  note: ReadNote,
): AsyncResult<RewriteWritten, ReadNoteError | WriteNoteError> => {
  const path = plan.moves.get(note.path) ?? note.path;
  return retryingChangedOutside(WRITE_TRIES, (again) =>
    gen(async function* () {
      const now = again ? { path: note.path, ...(yield* await vault.readNote(path)) } : note;
      const [rewrite] = rewriteLinks(plan, [now]);
      if (rewrite === undefined) return "Unchanged" as const;
      yield* await vault.writeNote(path, rewrite.text, now.version);
      return "Written" as const;
    }),
  );
};

/** How a move with its links rewritten went, once files moved. */
export type Rewritten = {
  /** The files that moved, old path to new: all of the move's, or those before it stopped. */
  readonly moved: Moves;
  /** The vault's files before that and after. */
  readonly plan: MovePlan;
  /** What the server did to the links in tasks' descriptions; undefined when nothing, or when it did not move them. */
  readonly descriptions: DescriptionsMoved | undefined;
  /** Why the move stopped partway; undefined when every file moved. */
  readonly stopped: PartlyMoved | undefined;
  /** How many notes and canvases had their links rewritten. */
  readonly rewritten: number;
  /** How many of them are canvases. */
  readonly rewrittenCanvases: number;
  /** The notes and canvases, at their paths after the move, whose links could not be read or written. */
  readonly notRewritten: readonly NotePath[];
};

/** The files a move moved: all of `moves`, or the ones before a folder's move stopped. */
const movedBy = (
  moves: Moves,
  move: Result<void, MoveFolderError>,
): Result<{ moved: Moves; stopped: PartlyMoved | undefined }, CreateFolderError | MoveError> => {
  if (move._tag === "Ok") return ok({ moved: moves, stopped: undefined });
  const { error } = move;
  return error._tag === "PartlyMoved" ? ok({ moved: error.moved, stopped: error }) : err(error);
};

/** The canvases at `paths`, which are not UTF-8, for `rewriteCanvases` to say which may name what moves. */
const bytesOf = async (vault: Vault, paths: readonly NotePath[]) =>
  Promise.all(
    paths.map(async (path) => {
      const read = await vault.readBytes(path);
      return { path, content: read._tag === "Ok" ? read.value : undefined };
    }),
  );

/**
 * Rewrites the links of the note at `path` open in an editor there, in the
 * editor's text, or the files the canvas open there names and links to, in
 * what it holds. `NotHeld` when none is open there, or a canvas that can save nothing.
 */
const rewriteOpen = (
  plan: MovePlan,
  path: NotePath,
  open: Pick<OpenNotes, "get" | "canvasAt">,
): FilesMoved => {
  const canvas = open.canvasAt(path);
  if (canvas !== undefined) return canvas.filesMoved(plan);
  const editor = open.get(path);
  if (editor === undefined) return "NotHeld";
  const replacementsFor = (text: string) => linkReplacements(plan, path, text);
  const hasSome = replacementsFor(editor.text()).length > 0;
  // With none in the text, one may still come back with an undo.
  editor.rewriteLinks(replacementsFor);
  return hasSome ? "Written" : "Unchanged";
};

/**
 * Rewrites the links of those of `notes` open on screen there. Resolves to
 * how many it rewrote, the canvases whose files stay as they were for now,
 * and the notes left to write to their files.
 */
const rewriteInEditors = (
  plan: MovePlan,
  notes: readonly ReadNote[],
  open: Pick<OpenNotes, "get" | "canvasAt">,
) => {
  let rewritten = 0;
  let rewrittenCanvases = 0;
  const tooLarge: NotePath[] = [];
  // Written under its editor, the next save would find the file changed and keep both.
  const toWrite = notes.filter(({ path }) => {
    const there = rewriteOpen(plan, path, open);
    if (there === "Written") {
      rewritten += 1;
      if (isCanvas(path)) rewrittenCanvases += 1;
    }
    if (there === "TooLarge") tooLarge.push(path);
    return there === "NotHeld";
  });
  return { rewritten, rewrittenCanvases, tooLarge, toWrite };
};

/**
 * Moves files (`move`) and rewrites the links a move changes in every
 * note, and the files canvases show. The notes are read before the move; a move that fails rewrites
 * nothing, and one that stops partway rewrites the links the files that
 * moved change. Each rewrite is written to the note's path after the move,
 * only if it is still the version read, else on the note read again.
 *
 * A note open in an editor, or a canvas, is rewritten there instead, with
 * what is not yet written, and saved as typing is; a canvas that can save
 * nothing, for its file is over the size limit or no canvas, is written as a
 * closed one, and read again. One that moves stops
 * writing just before the move (`OpenNote.hold`), so nothing typed is
 * written to the path it leaves, and goes on at its new path.
 *
 * Resolves to how the rewriting went, or the move's error; a note that
 * cannot be written does not undo the move.
 */
export const moveRewritingLinks = async (
  linked: LinkedMove,
): AsyncResult<Rewritten, CreateFolderError | MoveError> => {
  const { vault, files, moves, open } = linked;
  const paths = linked.mayLink ?? files.targets.map((target) => target.path).filter(canOpen);
  const reading = (done: number) =>
    linked.onProgress({ stage: "reading", done, total: paths.length });
  reading(0);
  const { notes, unread, notText } = await readNotes(vault, paths, { onRead: reading });
  const notTextCanvases = await bytesOf(vault, notText.filter(isCanvas));
  const movingEditors = [...moves.keys()].flatMap((from) => {
    const editor = open.fileAt(from);
    return editor === undefined ? [] : [{ from, editor }];
  });
  const resumes = await Promise.all(movingEditors.map(({ editor }) => editor.hold()));
  const done = movedBy(moves, await linked.move());
  if (done._tag === "Err") {
    resumes.forEach((resume) => resume());
    return done;
  }
  const { moved, stopped } = done.value;
  const plan = { before: files, after: filesAfterMoves(files, moved), moves: moved };
  const inEditors = rewriteInEditors(plan, notes, open);
  for (const { from, editor } of movingEditors) {
    const to = moved.get(from);
    if (to !== undefined) editor.movedTo(to);
  }
  resumes.forEach((resume) => resume());
  const withRewrites = inEditors.toWrite.filter((note) => rewriteLinks(plan, [note]).length > 0);
  const writing = (count: number) =>
    linked.onProgress({ stage: "writing", done: count, total: withRewrites.length });
  let { rewritten, rewrittenCanvases } = inEditors;
  const canvases = notes.flatMap(({ path, text }) =>
    isCanvas(path) ? [{ path, content: text }] : [],
  );
  const notRewritten = [
    ...[...unread, ...inEditors.tooLarge].map((path) => moved.get(path) ?? path),
    ...rewriteCanvases(plan, [...canvases, ...notTextCanvases]).notRewritten,
  ];
  for (const [index, note] of withRewrites.entries()) {
    writing(index);
    const written = await writeRewrite(vault, plan, note);
    if (written._tag === "Err") notRewritten.push(moved.get(note.path) ?? note.path);
    else if (written.value === "Written") {
      rewritten += 1;
      if (isCanvas(note.path)) rewrittenCanvases += 1;
      open.canvasAt(moved.get(note.path) ?? note.path)?.readAgain();
    }
  }
  writing(withRewrites.length);
  return ok({
    moved,
    plan,
    descriptions: undefined,
    stopped,
    rewritten,
    rewrittenCanvases,
    notRewritten,
  });
};

/** What moving files with the server rewriting their links needs. */
export type ServerLinkedMove = {
  /** The vault's files before the move: the listing (ADR 0006). */
  readonly files: VaultFiles;
  /** Every file that moves, old path to new: one file, or all of a folder's. */
  readonly moves: Moves;
  /** Renames on the server, rewriting the links there (the adapter's capability). */
  readonly renameWithLinks: (
    beforeMove: () => Promise<void>,
  ) => ReturnType<ExtendedCapabilities["renameWithLinks"]>;
  /** The notes and the canvas open on screen. */
  readonly open: Pick<OpenNotes, "get" | "canvasAt" | "fileAt">;
};

/**
 * Moves files with the server rewriting the links in every note, in one
 * step (ADR 0011): nothing is read here. A note open in an editor, or a
 * canvas, gets the same rewrites in what it holds, with what is not yet written, so its next
 * save carries them; the server's copy has them already, and the save that
 * meets it is sent again on it (`writeRedoingRelinks`), not kept twice, or
 * not at all when the rewrites are all it has: a rename is no modification.
 * A canvas that can save nothing is only read again.
 * One that moves stops writing during the move and goes on at its new path.
 * So does an open canvas that stays, which is not read again meanwhile
 * either: with the server's rewrites in it already, its links would be taken
 * for ones from before the move.
 */
export const moveOnServerRewritingLinks = async (
  linked: ServerLinkedMove,
): AsyncResult<Rewritten, ServerMoveError> => {
  const { files, moves, open } = linked;
  const canvases = files.targets.flatMap(({ path }) => {
    const canvas = moves.has(path) ? undefined : open.canvasAt(path);
    return canvas === undefined ? [] : [canvas];
  });
  let movingEditors: readonly { readonly to: NotePath; readonly editor: OpenFile }[] = [];
  let resumes: readonly (() => void)[] = [];
  const renamed = await linked.renameWithLinks(async () => {
    movingEditors = [...moves].flatMap(([from, to]) => {
      const editor = open.fileAt(from);
      return editor === undefined ? [] : [{ to, editor }];
    });
    const held = [...movingEditors.map(({ editor }) => editor), ...canvases];
    resumes = await Promise.all(held.map((each) => each.hold()));
  });
  const plan = { before: files, after: filesAfterMoves(files, moves), moves };
  if (renamed._tag === "Ok") {
    for (const { path } of files.targets) rewriteOpen(plan, path, open);
    for (const { to, editor } of movingEditors) editor.movedTo(to);
  }
  resumes.forEach((resume) => resume());
  if (renamed._tag === "Ok") {
    // One that took nothing shows what the server made of it; the others meet it as they save.
    for (const path of renamed.value.rewritten) open.canvasAt(path)?.readAgain();
  }
  if (renamed._tag === "Err") return renamed;
  return ok({
    moved: moves,
    plan,
    descriptions: renamed.value.descriptions,
    stopped: undefined,
    rewritten: renamed.value.rewritten.length,
    rewrittenCanvases: renamed.value.rewritten.filter(isCanvas).length,
    notRewritten: renamed.value.notRewritten,
  });
};
