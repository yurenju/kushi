/**
 * Moving files in the open vault from inside Kushi (改名 is a move within
 * the same folder): the flow the file tree runs, so the moves Kushi makes
 * all go the same way. Moves found outside Kushi are never taken for
 * renames here; they show as a file gone and one added.
 */
import { vaultFilesOf } from "@kushi/core/core/links/index.ts";
import {
  folderAt,
  folderOf,
  isCanvas,
  isWithin,
  type CreateFolderError,
  type MoveError,
  moveFolder,
  movedWhole,
  moveOneFile,
  nameOf,
  type NotePath,
  type PartlyMoved,
  planFolderMove,
  type Vault,
  type VaultFolder,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import type { DescriptionsMoved } from "@kushi/core/sync/index.ts";
import { failureOf, fileAt, folderAt as folderPath } from "@kushi/core/sync/diagnostics/index.ts";
import { CannotTakeName } from "../../adapters/local-copy-rename.ts";
import { NotOnServer } from "../../adapters/local-copy.ts";
import { adapterIn } from "@kushi/core/sync/remote-sync.ts";
import { filesIn, useOpening, usePanes } from "../panes/panes.tsx";
import { type NoticeAction, type Notices, useNotices } from "../notice/notices.ts";
import {
  type LinkProgress,
  moveOnServerRewritingLinks,
  moveRewritingLinks,
  type Rewritten,
} from "./link-rewriting.ts";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { useMatchedRecords } from "../tasks/matched-records.ts";
import { useTaskStore } from "../tasks/task-store.ts";
import { useComingBack } from "./coming-back.ts";
import { isBeingMoved, useMoves } from "./moves.ts";
import { showRenamingOff } from "./remote-status.ts";
import { moveCanvasPlaces } from "../canvas/canvas-places.ts";
import { useNoteTitles } from "./note-titles.ts";
import { useRecentNotes } from "./recent-notes.ts";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { movingMessages } from "./moving.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A file's or folder's name as notices say it: a note's without `.md`, anything else's whole. */
export const shownName = (path: NotePath): string => withoutNoteExtension(nameOf(path));

/** Says that the file at `from` was not renamed, or, by `moving`, not moved, for a cause a Local Copy may name. */
const refusedText = (from: NotePath, moving: boolean, cause: unknown): string => {
  const name = shownName(from);
  if (cause instanceof CannotTakeName) {
    return t(moving ? movingMessages.notMovedBadName : movingMessages.notRenamedBadName, { name });
  }
  if (!(cause instanceof NotOnServer)) {
    return t(moving ? movingMessages.notMovedFailed : movingMessages.notRenamedFailed, { name });
  }
  const file = shownName(cause.path);
  if (isWithin(cause.path, from)) {
    return t(moving ? movingMessages.notMovedUnsynced : movingMessages.notRenamedUnsynced, {
      name,
      file,
    });
  }
  return t(moving ? movingMessages.notMovedLinksUnsynced : movingMessages.notRenamedLinksUnsynced, {
    name,
    file,
  });
};

/** Says why the file at `from` was not moved to `to`; it stays until closed. */
const showNotMoved = (
  notices: Notices,
  from: NotePath,
  to: NotePath,
  error: CreateFolderError | MoveError,
) => {
  const key = `not-moved:${from}`;
  const name = shownName(from);
  // Within its folder, it is only renamed.
  const moving = folderOf(from) !== folderOf(to);
  const text = match(error, {
    AlreadyExists: (): string =>
      t(moving ? movingMessages.notMovedExists : movingMessages.notRenamedExists, {
        name,
        taken: shownName(to),
      }),
    FileNotFound: () =>
      t(moving ? movingMessages.notMovedGone : movingMessages.notRenamedGone, { name }),
    ChangedOutside: () =>
      t(moving ? movingMessages.notMovedChanging : movingMessages.notRenamedChanging, { name }),
    VaultAccessFailed: ({ cause }) => refusedText(from, moving, cause),
  });
  notices.show({
    key,
    tone: "warn",
    text,
    actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(key) }],
  });
};

/**
 * Says a folder's move stopped partway: which file did not move, and why;
 * it and the files after it are still in the folder. Stays until closed.
 */
const showPartlyMoved = (notices: Notices, folder: NotePath, stopped: PartlyMoved) => {
  const key = `not-moved:${folder}`;
  const names = { folder: shownName(folder), name: shownName(stopped.failed) };
  const text = match(stopped.error, {
    AlreadyExists: (): string =>
      t(movingMessages.partlyExists, { ...names, taken: shownName(stopped.to) }),
    FileNotFound: () => t(movingMessages.partlyGone, names),
    ChangedOutside: () => t(movingMessages.partlyChanging, names),
    VaultAccessFailed: () => t(movingMessages.partlyFailed, names),
  });
  notices.show({
    key,
    tone: "warn",
    text,
    actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(key) }],
  });
};

/** One notice for rewriting links: its progress, then how it went. */
export const LINKS_NOTICE = "moving-links";

/** What is said of notes alone, of canvases alone, and of both. */
type LinkingFiles = {
  readonly notes: Message<"count">;
  readonly canvases: Message<"count">;
  readonly both: Message<"notes" | "canvases">;
};

const UPDATED: LinkingFiles = {
  notes: movingMessages.notesUpdated,
  canvases: movingMessages.canvasesUpdated,
  both: movingMessages.bothUpdated,
};
/** The same, before what was not updated (`someLeft`). */
const SOME_UPDATED: LinkingFiles = {
  notes: movingMessages.someNotesUpdated,
  canvases: movingMessages.someCanvasesUpdated,
  both: movingMessages.someBothUpdated,
};
const LEFT: LinkingFiles = {
  notes: movingMessages.notesLeft,
  canvases: movingMessages.canvasesLeft,
  both: movingMessages.bothLeft,
};

/** Says `said` of `files` files, `canvases` of them canvases, the rest notes. */
const ofLinkingFiles = (said: LinkingFiles, files: number, canvases: number): string => {
  const notes = files - canvases;
  if (canvases === 0) return t(said.notes, { count: notes });
  return notes === 0 ? t(said.canvases, { count: canvases }) : t(said.both, { notes, canvases });
};

/** How far rewriting links is: how many notes are checked, then how many rewrites are written. */
const showProgress = (notices: Notices, { stage, done, total }: LinkProgress) =>
  notices.show({
    key: LINKS_NOTICE,
    tone: "info",
    text: t(stage === "reading" ? movingMessages.checkingLinks : movingMessages.updatingLinks, {
      done,
      total,
    }),
  });

/**
 * What to say of the links in tasks' descriptions: nothing when none had to
 * change, so a move with none is told as before there were any.
 */
const ofTasks = (descriptions: DescriptionsMoved | undefined): readonly string[] => [
  ...(descriptions === undefined || descriptions.rewritten === 0
    ? []
    : [t(movingMessages.tasksUpdated, { count: descriptions.rewritten })]),
  ...(descriptions?.left === true ? [t(movingMessages.tasksLeft)] : []),
];

/** `sentences`, one after the other. */
const together = (sentences: readonly string[]): string =>
  sentences.reduce((first, second) => t(movingMessages.andTasks, { first, second }));

/**
 * How rewriting the links went: how many notes, canvases and tasks changed, or that none
 * needed to, so the person knows nothing was left out. Notes whose links could not be written are listed by path
 * (two may share a name), each opening its note, and the notice stays
 * until closed. `first` is said before all that, and one that stays has
 * `actions` before its 關閉.
 */
export const showRewritten = (
  notices: Notices,
  {
    rewritten,
    rewrittenCanvases,
    notRewritten,
  }: Pick<Rewritten, "rewritten" | "rewrittenCanvases" | "notRewritten">,
  descriptions: DescriptionsMoved | undefined,
  open: (path: NotePath) => void,
  {
    first,
    actions = [],
  }: { readonly first?: string; readonly actions?: readonly NoticeAction[] } = {},
) => {
  const tasks = [...(first === undefined ? [] : [first]), ...ofTasks(descriptions)];
  const close = { label: t(commonMessages.close), run: () => notices.dismiss(LINKS_NOTICE) };
  const buttons = [...actions, close];
  if (notRewritten.length > 0) {
    const left = ofLinkingFiles(LEFT, notRewritten.length, notRewritten.filter(isCanvas).length);
    notices.show({
      key: LINKS_NOTICE,
      tone: "warn",
      // The list of what was left comes right after the text.
      text: together([
        ...tasks,
        rewritten === 0
          ? left
          : t(movingMessages.someLeft, {
              updated: ofLinkingFiles(SOME_UPDATED, rewritten, rewrittenCanvases),
              left,
            }),
      ]),
      notes: notRewritten.map((path) => ({
        label: withoutNoteExtension(path),
        run: () => open(path),
      })),
      actions: buttons,
    });
    return;
  }
  const files = rewritten === 0 ? [] : [ofLinkingFiles(UPDATED, rewritten, rewrittenCanvases)];
  const said = [...files, ...tasks];
  const text = said.length === 0 ? t(movingMessages.noLinks) : together(said);
  notices.show(
    descriptions?.left === true
      ? { key: LINKS_NOTICE, tone: "warn", text, actions: buttons }
      : { key: LINKS_NOTICE, tone: "info", text },
  );
};

/** How often, in notes read, the progress is shown again. */
const PROGRESS_EVERY = 16;

/** Shows how far rewriting links is, as it goes on. */
export const progressShownIn =
  (notices: Notices) =>
  (progress: LinkProgress): void => {
    // Reads come fast and many; rewrites, fewer and slower, each show.
    const often = progress.stage === "writing" || progress.done % PROGRESS_EVERY === 0;
    if (often || progress.done === progress.total) showProgress(notices, progress);
  };

/** Moving files in a folder: the steps, and every file's path before and after. */
const folderMoveOf = (folder: VaultFolder, to: NotePath) => {
  const plan = planFolderMove(folder, to);
  return { moves: plan.files, move: (vault: Vault) => moveFolder(vault, plan) };
};

/** Moving one file. */
const fileMoveOf = (from: NotePath, to: NotePath) => ({
  moves: new Map([[from, to]]),
  move: (vault: Vault) => moveOneFile(vault, from, to),
});

/** Who says why a move failed: `onNotMoved` has said it, or the notice is to. */
export type NotMovedSaid = "said" | "showNotice";

/**
 * Moves a file or a folder of the open vault, for the file tree; a folder
 * moves with everything in it, file by file (`moveFolder`). First every
 * change typed is written, so nothing is left to write to an old path;
 * then the files move, and the links to them in every note are rewritten
 * (ADR 0009), all of a folder's moves at once, the progress and how many
 * notes changed shown in a notice, along with the notes whose links could
 * not be written; an open note moved goes on at its new path (address,
 * breadcrumb and saving), and pages further back in the history find what
 * moved (`Moves`); `onMoved` is called; and the vault is listed
 * again, so the tree, link suggestions and embeds have the new names. The
 * vault's settings with the path of what moved, and the tasks linked to a
 * folder that did, have the new one too, and so do the links in tasks'
 * descriptions; a Kushi server changes them as it moves. A
 * move that fails says why in a notice and rewrites no link; a folder's
 * move that stops partway says which file stayed, and rewrites the links
 * the files that moved change. Either way the vault is listed again.
 * From the start what is renamed is shown by its new name (`useShownPath`),
 * and until it is over neither it, what is in it nor a folder it is in is
 * moved again, nor anything into it: a notice says so, and it resolves to false.
 * `onNotMoved`, when given, is told why a move failed first, and may say
 * it itself in place of the notice (`NotMovedSaid`). Resolves to whether
 * everything moved.
 */
export const useMoveEntry = (): ((
  from: NotePath,
  to: NotePath,
  onMoved?: () => void,
  onNotMoved?: (error: CreateFolderError | MoveError) => NotMovedSaid,
) => Promise<boolean>) => {
  const vault = useVault();
  const capabilities = useCapabilities();
  const { autosaves, openNotes, leftNotes } = useSaving();
  const listing = useVaultListing();
  const recentNotes = useRecentNotes();
  const titles = useNoteTitles();
  const moves = useMoves();
  const comingBack = useComingBack();
  const matchedRecords = useMatchedRecords();
  const settings = useVaultSettings();
  const tasks = useTaskStore();
  const notices = useNotices();
  const opening = useOpening();
  const recorder = useRecorder();
  const panes = usePanes();
  const moveNow = async (
    from: NotePath,
    to: NotePath,
    over: () => void,
    onMoved?: () => void,
    onNotMoved?: (error: CreateFolderError | MoveError) => NotMovedSaid,
  ): Promise<boolean> => {
    const operation = recorder.start("EntryMoved");
    const adapter = adapterIn({ vault, capabilities }, operation.id);
    const { renameWithLinks } = adapter.capabilities;
    // One in the folder that only a listing tells of would be left behind by its open editor.
    if (listing.provisional()) await listing.firstEnded;
    operation.step("save");
    await autosaves.flush();
    operation.step("move");
    const folder = folderAt(listing.tree() ?? [], from);
    const { moves: paths, move } =
      folder === undefined ? fileMoveOf(from, to) : folderMoveOf(folder, to);
    const tasksFollow = renameWithLinks === undefined ? undefined : tasks.beforeServerMove();
    // Listed before a file can be picked to move; with no listing, no link is rewritten.
    const files = listing.files() ?? vaultFilesOf([]);
    const result =
      renameWithLinks === undefined
        ? await moveRewritingLinks({
            vault: adapter.vault,
            files,
            moves: paths,
            move: () => move(adapter.vault),
            open: openNotes,
            onProgress: progressShownIn(notices),
          })
        : await moveOnServerRewritingLinks({
            files,
            moves: paths,
            renameWithLinks: (beforeMove) => renameWithLinks(from, to, beforeMove),
            open: openNotes,
          });
    const pathOf = folder === undefined ? fileAt : folderPath;
    const about = {
      how: folderOf(from) === folderOf(to) ? "rename" : "move",
      path: pathOf(from),
      to: pathOf(to),
      planned: paths.size,
    } as const;
    switch (result._tag) {
      case "Ok": {
        const { moved, plan, stopped, rewritten, notRewritten } = result.value;
        operation.end({
          ...about,
          outcome: stopped === undefined ? "moved" : "partly",
          files: moved.size,
          rewritten,
          notRewritten: notRewritten.length,
          ...(stopped === undefined
            ? {}
            : { ...failureOf(stopped.error), stoppedAt: fileAt(stopped.failed) }),
        });
        recentNotes.moved(moved);
        leftNotes.linksMoved(plan);
        leftNotes.moved(moved);
        moveCanvasPlaces(vault.name, moved);
        const made = stopped === undefined ? new Map([[from, to]]) : moved;
        moves.add(made);
        matchedRecords.moved(made);
        const places = stopped === undefined ? new Map([[from, to]]) : movedWhole(paths, moved);
        const folders = new Map([...places].filter(([place]) => !paths.has(place)));
        const isByServer = renameWithLinks !== undefined;
        // Under way before the page of a main note is at its new address.
        const sayRewritten = (descriptions: DescriptionsMoved | undefined) =>
          showRewritten(notices, result.value, descriptions, (path) =>
            opening.open({ kind: "file", path }),
          );
        if (isByServer) sayRewritten(result.value.descriptions);
        const following = tasksFollow
          ? tasksFollow.made(plan)
          : tasks.moved(plan, folders).then(sayRewritten);
        // Wherever a moved file is shown, it goes on; the address follows the pane in use.
        const movedTo = new Map<string, NotePath>(moved);
        panes.moved((path) => movedTo.get(path) ?? path);
        if (stopped !== undefined) showPartlyMoved(notices, from, stopped);
        else {
          onMoved?.();
          titles.moved(made);
          // Told of the move by now, what shows it does not take it for gone.
          listing.moved(from, to);
        }
        over();
        // Read first, they are found to have followed; only a server from before that leaves them to this.
        const settingsFollow = async () => {
          if (isByServer) await settings.read();
          await settings.moved(places);
        };
        await Promise.all([following, settingsFollow(), listing.list()]);
        // On screen as it was read, it would still show its files where they were.
        if (filesIn(panes.now()).some(isCanvas)) await comingBack.run();
        return stopped === undefined;
      }
      case "Err":
        operation.end({
          ...about,
          outcome: "failed",
          files: 0,
          rewritten: 0,
          notRewritten: 0,
          ...failureOf(result.error),
        });
        notices.dismiss(LINKS_NOTICE);
        await tasksFollow?.failed();
        over();
        if (onNotMoved?.(result.error) !== "said") showNotMoved(notices, from, to, result.error);
        // Some of it may have changed all the same (a folder created before a move failed).
        await listing.list();
        return false;
      default:
        return unreachable(result);
    }
  };
  return async (from, to, onMoved, onNotMoved) => {
    // Begun from a box or a dialog open since before the move under way.
    // Nor to a folder that will not be there.
    const isGoing = moves.underWay().some((move) => isWithin(to, move.from));
    if (isGoing || isBeingMoved(moves.underWay(), from)) {
      showRenamingOff(notices, "underWay");
      return false;
    }
    const over = moves.begin(from, to);
    try {
      return await moveNow(from, to, over, onMoved, onNotMoved);
    } finally {
      over();
    }
  };
};
