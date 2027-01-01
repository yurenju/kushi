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
  filesIn as filesUnder,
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
import {
  type NoticeAction,
  type Notices,
  showClosableWarning,
  useNotices,
} from "../notice/notices.ts";
import { sentences } from "../joining.ts";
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
import { remoteViewOf, renamingOffSaid, showRenamingOff, whyRenamingOff } from "./remote-status.ts";
import { moveCanvasPlaces } from "../canvas/canvas-places.ts";
import { useNoteTitles } from "./note-titles.ts";
import { useRecentNotes } from "./recent-notes.ts";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useCapabilities, useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { type Message } from "@kushi/core/lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { ActivityEntry } from "@kushi/core/sync/protocol.ts";
import { undoableMoves } from "../activity/undoable-moves.ts";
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

/** What a move that was made says: what has which name, or is where, now. */
const MADE = {
  renamed: movingMessages.renamed,
  moved: movingMessages.moved,
  movedToTop: movingMessages.movedToTop,
};
/** The same of one undone (復原), and while it is being. */
const UNDONE = {
  renamed: movingMessages.renamedBack,
  moved: movingMessages.movedBack,
  movedToTop: movingMessages.movedBackToTop,
};
const UNDOING = {
  renamed: movingMessages.renamingBack,
  moved: movingMessages.movingBack,
  movedToTop: movingMessages.movingBackToTop,
};

/** Of `said`, what it says of the move from `from` to `to`. */
const sayingOf = (said: typeof MADE | typeof UNDONE | typeof UNDOING, { from, to }: MadeMove) => {
  const folder = folderOf(to);
  if (folder === folderOf(from)) return t(said.renamed, { name: shownName(to) });
  return folder === undefined ? t(said.movedToTop) : t(said.moved, { folder: nameOf(folder) });
};

/** Why an undo was not made, and whether trying again may help. */
type NotUndone = { readonly why: string; readonly again: boolean };

/** What is said of one that is not where it was put: it, and not what has its path by now, was to go back. */
const notThere = (): NotUndone => ({ why: t(movingMessages.whyGone), again: false });

const whyNotUndone = (error: CreateFolderError | MoveError): NotUndone =>
  match(error, {
    AlreadyExists: () => ({ why: t(movingMessages.whyExists), again: true }),
    FileNotFound: notThere,
    ChangedOutside: () => ({ why: t(movingMessages.whyChanging), again: true }),
    VaultAccessFailed: ({ cause }) => {
      if (cause instanceof CannotTakeName) {
        return { why: t(movingMessages.whyBadName), again: true };
      }
      if (cause instanceof NotOnServer) {
        return { why: t(movingMessages.whyUnsynced, { file: shownName(cause.path) }), again: true };
      }
      return { why: t(movingMessages.whyFailed), again: true };
    },
  });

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

/** `texts`, one after the other. */
const together = (texts: readonly string[]): string =>
  texts.reduce((first, second) => t(movingMessages.andTasks, { first, second }));

/**
 * Says `first`, what was done, then how rewriting the links went: how many
 * notes, canvases and tasks changed. Notes whose links could not be written
 * are listed by path (two may share a name), each opening its note, and the
 * notice stays until closed. `actions` are its buttons, before 關閉 on one
 * that stays. With `onlyFirst`, no links are spoken of but those not
 * updated. With nothing to say there is no notice.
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
    onlyFirst = false,
  }: {
    readonly first?: string | undefined;
    readonly actions?: readonly NoticeAction[];
    readonly onlyFirst?: boolean;
  } = {},
) => {
  const done = first === undefined ? [] : [first];
  const tasks = ofTasks(descriptions);
  const close = { label: t(commonMessages.close), run: () => notices.dismiss(LINKS_NOTICE) };
  const buttons = [...actions, close];
  if (notRewritten.length > 0) {
    const left = ofLinkingFiles(LEFT, notRewritten.length, notRewritten.filter(isCanvas).length);
    notices.show({
      key: LINKS_NOTICE,
      tone: "warn",
      // The list of what was left comes right after the text.
      text: together([
        ...done,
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
  if (descriptions?.left === true) {
    const text = together([...done, ...files, ...tasks]);
    notices.show({ key: LINKS_NOTICE, tone: "warn", text, actions: buttons });
    return;
  }
  const said = onlyFirst ? done : [...done, ...files, ...tasks];
  if (said.length === 0) {
    notices.dismiss(LINKS_NOTICE);
    return;
  }
  notices.show({
    key: LINKS_NOTICE,
    tone: "info",
    text: together(said),
    ...(actions.length === 0 ? {} : { actions }),
  });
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
const folderMoveOf = (
  folder: VaultFolder,
  to: NotePath,
  mayBeThere?: (folder: NotePath) => boolean,
) => {
  const plan = planFolderMove(folder, to);
  return { moves: plan.files, move: (vault: Vault) => moveFolder(vault, plan, mayBeThere) };
};

/** Moving one file. */
const fileMoveOf = (from: NotePath, to: NotePath) => ({
  moves: new Map([[from, to]]),
  move: (vault: Vault) => moveOneFile(vault, from, to),
});

/** Who says why a move failed: `onNotMoved` has said it, or the notice is to. */
export type NotMovedSaid = "said" | "showNotice";

/** What goes with a move (`useMoveEntry`). */
export type MoveOptions = {
  /** Called once everything moved. */
  readonly onMoved?: () => void;
  /** Told why the move failed first, and may say it itself in place of the notice. */
  readonly onNotMoved?: (error: CreateFolderError | MoveError) => NotMovedSaid;
  /** Whether its notice offers 復原; true when not given. */
  readonly canBeUndone?: boolean;
};

/** A move that was made: what was at `from` is at `to`. */
export type MadeMove = { readonly from: NotePath; readonly to: NotePath };

/** Tells whether the very thing that was moved is still where it was put; undefined when that cannot be told now. */
export type StillThere = () => Promise<boolean | undefined>;

/** Undoes a move made (`useUndoMove`), once it was told that it is still there. */
export type UndoMove = (made: MadeMove, isStillThere: StillThere) => Promise<boolean>;

/**
 * Moves a file or a folder of the open vault, for the file tree; a folder
 * moves with everything in it, file by file (`moveFolder`). First every
 * change typed is written, so nothing is left to write to an old path;
 * then the files move, and the links to them in every note are rewritten
 * (ADR 0009), all of a folder's moves at once, the progress and how many
 * notes changed shown in a notice, along with the notes whose links could
 * not be written, and a button that undoes it (復原), unless only a part of a
 * folder moved or a new note got its first name, which is only spoken of for
 * the links to it; an open note moved goes on at its new path (address,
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
 * Resolves to whether everything moved.
 */
export const useMoveEntry = (): ((
  from: NotePath,
  to: NotePath,
  options?: MoveOptions,
) => Promise<boolean>) => useMover().moveEntry;

/**
 * Undoes a rename or a move (復原): moves what it moved back, the way any
 * move goes, so the links go back too and what was written since stays. Its
 * notice takes the place of the one it was asked from: that it is going on,
 * then that it is done, or why it is not, with 再試一次 where that may
 * help. Resolves to whether it was done.
 */
export const useUndoMove = (): UndoMove => useMover().undoMove;

const useMover = () => {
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
    { onMoved, onNotMoved, canBeUndone = true, isUndo = false }: MoveOptions & { isUndo?: boolean },
  ): Promise<boolean> => {
    const operation = recorder.start("EntryMoved");
    const adapter = adapterIn({ vault, capabilities }, operation.id);
    const { renameWithLinks } = adapter.capabilities;
    // One in the folder that only a listing tells of would be left behind by its open editor.
    if (listing.provisional() || listing.tree() === undefined) await listing.firstEnded;
    operation.step("save");
    await autosaves.flush();
    operation.step("move");
    const tree = listing.tree() ?? [];
    const folder = folderAt(tree, from);
    // Left behind by the move undone, for a file Kushi does not list (`.DS_Store`).
    const isLeftEmpty = (path: NotePath) => {
      const there = folderAt(tree, path);
      return isUndo && there !== undefined && filesUnder(there.children).length === 0;
    };
    const { moves: paths, move } =
      folder === undefined ? fileMoveOf(from, to) : folderMoveOf(folder, to, isLeftEmpty);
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
        const isFirstName = moves.isToBeNamed(from) && nameOf(from) !== nameOf(to);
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
        titles.moved(made);
        const places = stopped === undefined ? new Map([[from, to]]) : movedWhole(paths, moved);
        const folders = new Map([...places].filter(([place]) => !paths.has(place)));
        const isByServer = renameWithLinks !== undefined;
        const offersUndo = canBeUndone && !isUndo && !isFirstName && stopped === undefined;
        const undo = offersUndo ? [undoOf({ from, to })] : [];
        // Under way before the page of a main note is at its new address.
        const sayRewritten = (descriptions: DescriptionsMoved | undefined) => {
          const isQuiet =
            isFirstName &&
            rewritten + notRewritten.length === 0 &&
            ofTasks(descriptions).length === 0;
          // Stopped partway, another notice says what moved.
          const first =
            stopped !== undefined || isQuiet
              ? undefined
              : sayingOf(isUndo ? UNDONE : MADE, { from, to });
          showRewritten(
            notices,
            result.value,
            descriptions,
            (path) => opening.open({ kind: "file", path }),
            {
              first,
              actions: undo,
              onlyFirst: isUndo && stopped === undefined,
            },
          );
        };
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
  /** Whether a move from `from` to `to` has to wait for one under way: it may take either elsewhere. */
  const hasToWait = (from: NotePath, to: NotePath): boolean =>
    isBeingMoved(moves.underWay(), from) ||
    // To a folder that will not be there.
    moves.underWay().some((move) => isWithin(to, move.from));
  const moveEntry = async (
    from: NotePath,
    to: NotePath,
    options: MoveOptions = {},
  ): Promise<boolean> => {
    // Begun from a box or a dialog open since before the move under way.
    if (hasToWait(from, to)) {
      showRenamingOff(notices, "underWay");
      return false;
    }
    const over = moves.begin(from, to);
    try {
      return await moveNow(from, to, over, options);
    } finally {
      over();
    }
  };

  /**
   * Tells from now on whether what was moved is still where it was put, and
   * not something else that got its path: what the server's activity log
   * says, where there is one, and else as far as listings can tell.
   */
  const stillThere = ({ from, to }: MadeMove): StillThere => {
    const isWatchedThere = moves.watch(to);
    const readLog = remoteOf(vault)?.activity;
    return async () => {
      if (readLog === undefined) {
        // With what was put in the folder outside Kushi since, which goes back with it.
        await listing.list();
        return isWatchedThere();
      }
      const entries: ActivityEntry[] = [];
      let before: string | undefined;
      do {
        const page = await readLog(before === undefined ? {} : { before });
        if (page._tag === "Err") return undefined;
        entries.push(...page.value.entries);
        const made = page.value.entries.find(
          ({ event }) =>
            (event.type === "moveFile" || event.type === "moveFolder") &&
            event.from === from &&
            event.to === to,
        );
        if (made !== undefined) return undoableMoves(entries, () => false).has(made.id);
        before = page.value.next;
      } while (before !== undefined);
      return false;
    };
  };

  /** 復原 of what was moved just now, for its notice. */
  const undoOf = (made: MadeMove): NoticeAction => {
    const isStillThere = stillThere(made);
    return { label: t(movingMessages.undo), run: () => void undoMove(made, isStillThere) };
  };

  const undoMove: UndoMove = async (made, isStillThere) => {
    const back = { from: made.to, to: made.from };
    const failed = ({ why, again }: NotUndone): false => {
      const name = shownName(back.from);
      const not =
        folderOf(back.from) === folderOf(back.to)
          ? t(movingMessages.notRenamedBack, { name, old: shownName(back.to) })
          : t(movingMessages.notMovedBack, { name });
      const retry = {
        label: t(commonMessages.tryAgain),
        run: () => void undoMove(made, isStillThere),
      };
      showClosableWarning(notices, LINKS_NOTICE, sentences(not, why), again ? [retry] : []);
      return false;
    };
    const whyOff = () => whyRenamingOff(remoteViewOf(vault), back.from);
    const off = hasToWait(back.from, back.to) ? "underWay" : whyOff();
    if (off !== undefined) return failed({ why: renamingOffSaid(off), again: true });
    const over = moves.begin(back.from, back.to);
    notices.show({
      key: LINKS_NOTICE,
      tone: "info",
      text: sayingOf(UNDOING, back),
      stays: true,
    });
    try {
      const isThere = await isStillThere();
      const offNow = whyOff();
      if (offNow !== undefined) return failed({ why: renamingOffSaid(offNow), again: true });
      if (isThere === undefined) return failed({ why: t(movingMessages.whyFailed), again: true });
      if (!isThere) return failed(notThere());
      return await moveNow(back.from, back.to, over, {
        isUndo: true,
        onNotMoved: (error) => {
          failed(whyNotUndone(error));
          return "said";
        },
      });
    } finally {
      over();
    }
  };

  return { moveEntry, undoMove };
};
