import { useRouteContext } from "@tanstack/react-router";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import {
  foldersAbove,
  foldersTo,
  isCanvas,
  isNote,
  type NotePath,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import {
  inUse,
  canSplitRight,
  type NodeId,
  type Pane,
  panesOf,
  placesIn,
  shownIn,
  use as putInUse,
} from "@kushi/core/core/panes/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import { downloadFile } from "../../adapters/download-file.ts";
import {
  type BrowserOfflineAccess,
  type OfflineAccess,
  remoteOf,
  type SyncedAdapter,
  type SyncToFolderFailed,
} from "../../adapters/remote-vault.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import { createOpenCanvases } from "@kushi/core/workflows/canvas/open-canvases.ts";
import { OpenCanvasesContext } from "../canvas/open-canvases-context.ts";
import { NoticeArea } from "../notice/notice-area.tsx";
import { useNotices } from "../notice/notices.ts";
import { QuickAdd } from "../tasks/quick-add.tsx";
import { TaskDrag } from "../tasks/task-drag.tsx";
import { toggleTheme } from "../theme/theme.ts";
import { VersionView } from "../update/version-view.tsx";
import { DropImport } from "../vault/drop-import.tsx";
import { usePublish } from "../publishing/use-publish.tsx";
import type { Published } from "../publishing/published.tsx";
import {
  useArticleStandings,
  usePublishedAt,
  usePublishing,
  useReadPublishing,
} from "../publishing/publishing-state.ts";
import {
  PUBLISHING_OFF,
  UNPUBLISHING_OFF,
  UPDATING_OFF,
} from "../publishing/publishing-notices.ts";
import { dateLabel } from "../days/day-text.ts";
import { isDay, localDay } from "@kushi/core/core/tasks/index.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { isListed, useExpandedFolders } from "../vault/expanded-folders.ts";
import { FileTree, type FileTreeHandle } from "../vault/file-tree.tsx";
import {
  fileOf,
  isOnTaskPage,
  PaneProvider,
  taskShownIn,
  useOpening,
  usePaneLayout,
  usePanes,
} from "../panes/panes.tsx";
import { hasHistory, historyAt } from "../panes/history-item.ts";
import { HiddenPanes, PaneView } from "../panes/pane-view.tsx";
import { PanesArea } from "../panes/panes-area.tsx";
import { panesMessages } from "../panes/panes.messages.ts";
import { FolderPage } from "../vault/folder-page.tsx";
import { useMoves } from "../vault/moves.ts";
import { useFilterFolder } from "../vault/filter-folder.ts";
import { EmbeddedNotesProvider } from "../vault/embedded-notes.tsx";
import { StoringProvider } from "../vault/storing-provider.tsx";
import { createImportRun, useConfirmLeavingWhileImporting } from "../vault/import-progress.ts";
import { createLeftListPlace } from "../vault/list-place.ts";
import { DeleteFileDialog } from "../vault/delete-file-dialog.tsx";
import { useMayBeThere } from "../vault/may-be-there.ts";
import { MoveEntryDialog } from "../vault/move-dialog.tsx";
import { useNewCanvas, useNewNote } from "../vault/new-note.ts";
import { RenameDialog } from "../vault/rename-dialog.tsx";
import { NoteList } from "../vault/note-list.tsx";
import {
  renamingOffInMenu,
  useRemoteStatus,
  useWhyRenamingOffIn,
  whyRenamingOff,
} from "../vault/remote-status.ts";
import { useSaving } from "../vault/saving-context.ts";
import { loadSidebarView, type SidebarView, storeSidebarView } from "../vault/sidebar-view.ts";
import { VaultContext } from "../vault/vault-context.ts";
import { Breadcrumb } from "./breadcrumb.tsx";
import { useImmersion } from "./immersion.ts";
import { LocalCopyFolderDialog, type NonEmptyFolder } from "./local-copy-folder-dialog.tsx";
import { type CommandActions, useCommandShortcuts } from "./commands.ts";
import { MarkProblemDialog, MarkProblemInFileDialog } from "./mark-problem-dialog.tsx";
import { focusOnce, useListFocus } from "./page-focus.ts";
import { OfferPageMenuContext, type PageMenu } from "./page-menu.ts";
import { PhoneBar } from "./phone-bar.tsx";
import { isOnText, usePageTexts, useReads, useTaps } from "./reading.ts";
import { useReadingAway } from "./reading-away.ts";
import { usePhoneLayout } from "./phone-layout.ts";
import {
  ListTopBar,
  type PhonePageInPane,
  PhoneTopBarStart,
  WritingTopBar,
} from "./phone-top-bar.tsx";
import {
  BrowseFoldersEntry,
  NewNoteEntry,
  RecentlyModifiedEntry,
  SearchEntry,
  TasksEntry,
  TodayEntry,
} from "./sidebar-entries.tsx";
import { useOpenThisMonth, useOpenThisWeek, useOpenToday } from "./today.tsx";
import { VaultMenu } from "./vault-menu.tsx";
import { OfflineAccessDialog, offlineAccessLabel } from "./offline-access-dialog.tsx";
import { leavePage, underNoDialog } from "./leave-page.ts";
import { commandTitle } from "./command-title.ts";
import { withShortcut } from "./with-shortcut.ts";
import { QuickSwitcher, type QuickSwitcherOpening } from "./quick-switcher.tsx";
import { moveSidebar, settleSidebar } from "./sidebar-motion.ts";
import { useIsTitled } from "../vault/note-titles.ts";
import { useSidebarOpen } from "./sidebar-open.ts";
import { SidebarEdge, SidebarWidthShell } from "./sidebar-width.tsx";
import { StopSyncDialog } from "./stop-sync-dialog.tsx";
import { syncStateOf } from "./sync-state.ts";
import { ShownSyncProvider, SyncStatus } from "./sync-status.tsx";
import { useFolderPage } from "./use-folder-page.ts";
import { sidebarMessages } from "./sidebar.messages.ts";
import { localCopyMessages } from "./local-copy.messages.ts";
import { markProblemMessages } from "./mark-problem.messages.ts";
import { noteListMessages } from "../vault/note-list.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * The writing screen with a vault open (AppShell in docs/design-system.md):
 * the sidebar that opens and closes, and the main area with its panes
 * (窗格), each with a top bar. The
 * phone layout (MobileShell there) shows one page at a time instead: at `/`
 * the list page, which is the sidebar's note list over the whole screen,
 * and elsewhere the pane in use, with the folder page in it at `/f/…`. Both are the same elements in both layouts,
 * so the editor and the list stay as they are when the width crosses 720px,
 * and the list page only hides behind a note.
 */
export const VaultShell = (props: {
  readonly vault: Vault;
  /** Opens `adapter` in place of the vault open now: the same vault, read and written elsewhere. */
  readonly onSwitch?: (adapter: VaultAdapter) => void;
  /** Shows the vault list, from 切換筆記庫…. */
  readonly onSwitchVault: () => void;
  /** 重新登入, once the server no longer accepts this device's sign-in. */
  readonly onSignInAgain?: () => void;
  /**
   * 離線存取 chosen in the vault list that takes the open vault (a folder
   * to pick, or 停止同步 to confirm), applied once the vault is open.
   */
  readonly applying?: OfflineAccess;
}) => {
  // The vault's notices, shown in the bottom right; only danger ones while immersed.
  const notices = useNotices();
  const [sidebarOpen, toggleSidebar] = useSidebarOpen();
  const shell = useRef<HTMLDivElement>(null);
  /** Opens or closes the sidebar as asked for by hand: it is seen to come or go. */
  const toggleSidebarByHand = useCallback(
    () => moveSidebar(shell.current, toggleSidebar),
    [toggleSidebar],
  );
  // Opened for a folder to be shown, maybe as it still goes: it is there at once, to be used.
  useLayoutEffect(() => {
    if (sidebarOpen && shell.current !== null) settleSidebar(shell.current);
  }, [sidebarOpen]);
  // The shell is made again for each vault, so this is the open vault's.
  const [sidebarView, setSidebarView] = useState(() => loadSidebarView(props.vault.name));
  /** The button that switches what the sidebar shows: 瀏覽目錄… or 最近修改, whichever is there. */
  const expandedFolders = useExpandedFolders(props.vault, sidebarView === "folders");
  const switchView = useRef<HTMLButtonElement>(null);
  /** Shows `view` in the sidebar from now on; the button pressed goes, so the focus is put on the one back. */
  const showInSidebar = (view: SidebarView) => {
    storeSidebarView(props.vault.name, view);
    flushSync(() => setSidebarView(view));
    switchView.current?.focus();
  };
  const fileTree = useRef<FileTreeHandle>(null);
  /** Shows the file tree in the sidebar from now on, with `folders` open. */
  const showTree = (folders: readonly NotePath[]) => {
    storeSidebarView(props.vault.name, "folders");
    flushSync(() => {
      if (!sidebarOpen) toggleSidebar();
      setSidebarView("folders");
      expandedFolders.expand(folders);
    });
  };
  /** Shows `folder` open in the file tree, with the focus on its row. */
  const browse = (folder: NotePath) => {
    showTree(foldersTo(folder));
    fileTree.current?.focusRow(folder);
  };
  // Kept, as the commands are: they are made on each render, which reads no ref.
  const focusCurrentRow = useCallback((path: NotePath) => fileTree.current?.focusCurrent(path), []);
  /** Shows the file at `path`, open in the pane in use, in the file tree, with the focus on its row. */
  const showInFileTree = (path: NotePath) => {
    showTree(foldersAbove(path));
    focusCurrentRow(path);
  };
  /** The filter folder (篩選目錄) the note list is narrowed to; undefined for the whole vault (全部). */
  const { filterFolder, choose, followMove } = useFilterFolder(props.vault.name);
  const moves = useMoves();
  const onMoveMade = useEffectEvent((from: NotePath, to: NotePath) => {
    expandedFolders.moved(from, to);
    followMove(from, to);
  });
  useEffect(() => moves.subscribeMade((from, to) => onMoveMade(from, to)), [moves]);
  /** How the quick switcher is open: matching notes, or commands (the command palette). */
  const [switching, setSwitching] = useState<QuickSwitcherOpening | undefined>(undefined);
  const openSwitcher = useCallback(() => setSwitching({ mode: "notes" }), []);
  const mainArea = useRef<HTMLDivElement>(null);
  const [typing, stopTyping] = useImmersion(mainArea);
  const opening = useOpening();
  const { clock, diagnostics } = useRouteContext({ from: "__root__" });
  const readActivity = remoteOf(props.vault)?.activity;
  const remote = useRemoteStatus(props.vault);
  const [settingOfflineAccess, setSettingOfflineAccess] = useState(false);
  const [markingProblem, setMarkingProblem] = useState(false);
  const [versionOpen, setVersionOpen] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const { openNotes } = useSaving();
  const panes = usePanes();
  const { layout, hidden, full, waiting } = usePaneLayout();
  const used = inUse(layout);
  const item = shownIn(used);
  const file = fileOf(item);
  const note = file !== undefined && isNote(file) ? file : undefined;
  /** What the page in each pane offers of its own: 找卡片 on a canvas. */
  const [offered, setOffered] = useState<ReadonlyMap<NodeId, CommandActions>>(new Map());
  const offer = useCallback(
    (pane: NodeId, actions: CommandActions) =>
      setOffered((last) => new Map(last).set(pane, actions)),
    [],
  );
  /** In the phone layout, for a finger, a text opens to be read, and is written in once asked to. */
  const reads = useReads();
  const [texts, offerText] = usePageTexts<NodeId>();
  const text = reads ? texts.get(used.id) : undefined;
  const writing = text?.editing === true;
  const isRead = text !== undefined && !writing;
  const readingAway = useReadingAway(mainArea, isRead, item);
  useTaps(mainArea, isRead, ({ point, target, second }) => {
    if (!second) readingAway.toggle();
    else if (isOnText(target, point)) text?.begin?.(point);
  });
  const listing = useVaultListing();
  const listed = useSyncExternalStore(listing.subscribe, listing.tree);
  const phone = usePhoneLayout();
  /** The phone layout's list page shows now. */
  const onListPage = phone && item.kind === "start";
  const listPage = useRef<HTMLDivElement>(null);
  /** Where the list page is while the computer's layout shows the file tree in its place. */
  const [leftPlace] = useState(createLeftListPlace);
  useListFocus(listPage, onListPage, note);
  /** The folder the pane in use is at, which the phone layout has a page for. */
  const { address: atFolder, folder, trail, goUp, leaveDeleted } = useFolderPage(item);
  const onFolderPage = phone && atFolder !== undefined;
  /** 更多 at the bottom of the phone layout, and what the page of each pane has for it. */
  const moreButton = useRef<HTMLButtonElement>(null);
  const [pageMenus] = useState(() => new Map<NodeId, PageMenu>());
  const offerPageMenu = useCallback(
    (pane: NodeId, menu: PageMenu | undefined) => {
      if (menu === undefined) pageMenus.delete(pane);
      else pageMenus.set(pane, menu);
    },
    [pageMenus],
  );
  /** The page the phone layout shows, of those in a pane. */
  const phonePage: PhonePageInPane =
    atFolder === undefined
      ? { kind: "note" }
      : { kind: "folder", folder, gone: atFolder._tag === "Gone", goUp };
  const onCanvas = file !== undefined && isCanvas(file);
  // Naming a folder on its page is not writing, nor is what is typed on the task page, a week, a month or the settings
  // page, or to find a card. A task's description, on the page the task has of its own, is.
  const onTaskPage = item.kind === "tasks" && !(phone && taskShownIn(item) !== undefined);
  const notWriting =
    onFolderPage ||
    onTaskPage ||
    item.kind === "week" ||
    item.kind === "month" ||
    item.kind === "settings" ||
    onCanvas;
  const immersed = (typing && !notWriting) || readingAway.away;
  const { bringBack } = readingAway;
  const reveal = useCallback(() => {
    stopTyping();
    bringBack();
  }, [stopTyping, bringBack]);
  // The computer's layout has the file tree for the folder the pane in use is at:
  // shown, and open down to it, as that or the layout comes to be so.
  const inTree = phone ? undefined : atFolder;
  const inTreeAt = inTree === undefined ? undefined : `/${folder ?? ""}`;
  const [shownInTree, setShownInTree] = useState<string | undefined>(undefined);
  if (inTreeAt !== shownInTree) {
    setShownInTree(inTreeAt);
    if (inTreeAt !== undefined) {
      setSidebarView("folders");
      if (!sidebarOpen) toggleSidebar();
      if (folder !== undefined) expandedFolders.expand(foldersTo(folder));
    }
  }
  // Typing is over once the note is put away: the next one starts with its top bar.
  useEffect(() => {
    if (onListPage) reveal();
    return notWriting ? reveal : undefined;
  }, [onListPage, notWriting, reveal]);
  /** The canvas 改名 is open for: it has no name on its page to edit. */
  const [renaming, setRenaming] = useState<NotePath | undefined>(undefined);
  /** The note, or the canvas, 搬移到… is open for, from ⋯ or the command palette. */
  const [movingNote, setMovingNote] = useState<NotePath | undefined>(undefined);
  /** The note, or the canvas, 刪除 asks about, from ⋯ or the command palette. */
  const [deletingNote, setDeletingNote] = useState<NotePath | undefined>(undefined);
  const mayBeThere = useMayBeThere();
  /** The choice 停止同步 waits to be confirmed for; undefined while it is not asked. */
  const [stopping, setStopping] = useState<BrowserOfflineAccess | undefined>(undefined);
  const { onSwitch } = props;
  /** A folder picked that is not empty, with how to upload it when it can be; undefined when none. */
  const [nonEmpty, setNonEmpty] = useState<
    | {
        readonly picked: NonEmptyFolder;
        readonly upload?: () => AsyncResult<SyncedAdapter, SyncToFolderFailed>;
      }
    | undefined
  >(undefined);
  const folderFailed = () =>
    notices.show({
      key: "local-copy-failed",
      tone: "danger",
      text: t(localCopyMessages.cannotUse),
    });
  /** Asks for a folder on this computer, then reads and writes the vault there, or says why not. */
  const pickFolder = (syncToFolder: NonNullable<NonNullable<typeof remote>["syncToFolder"]>) =>
    void syncToFolder().then((outcome) =>
      match(outcome, {
        Ok: ({ value }) => {
          if (value._tag === "Synced") onSwitch?.(value.adapter);
          if (value._tag === "UploadExisting") {
            setNonEmpty({ picked: value, upload: value.upload });
          }
          if (value._tag === "NotEmpty") setNonEmpty({ picked: value });
        },
        Err: folderFailed,
      }),
    );
  /** Applies 離線存取: 同步到電腦上的目錄 asks for the folder, then reads and writes the vault there. */
  const applyOfflineAccess = (access: OfflineAccess) => {
    if (remote === undefined) return;
    // Away from a folder on this computer: 停止同步 asks first.
    if (access !== "folder" && remote.stopSync !== undefined) {
      setStopping(access);
      return;
    }
    const syncToFolder = remote.syncToFolder;
    if (access !== "folder" || syncToFolder === undefined) {
      remote.setOfflineAccess(access);
      return;
    }
    pickFolder(syncToFolder);
  };
  /** Stops syncing to the folder on this computer, and opens the vault as it is kept from now on. */
  const stopSync = (access: BrowserOfflineAccess) => {
    void remote?.stopSync?.(access).then((stopped) =>
      match(stopped, {
        Ok: ({ value }) => onSwitch?.(value),
        Err: () =>
          notices.show({
            key: "stop-sync-failed",
            tone: "danger",
            text: t(localCopyMessages.stopFailed, { folder: remote.localFolder ?? "" }),
          }),
      }),
    );
  };
  /** 繼續使用「〈目錄〉」: asked in the click, so the browser may ask the person. */
  const allowFolder = () => {
    void remote?.allowFolder?.().then((adapter?: SyncedAdapter) => {
      if (adapter !== undefined) onSwitch?.(adapter);
    });
  };
  const applyChosen = useEffectEvent((access: OfflineAccess) => applyOfflineAccess(access));
  /** Marks a problem in local mode: in a file for the person to hand on, as nothing may be sent. */
  const downloadDiagnostics = async (words: string) => {
    const saved = await diagnostics.markInFile(words);
    downloadFile(saved);
    notices.show({
      key: "diagnostic-file",
      tone: "info",
      text: t(markProblemMessages.downloaded, { file: saved.name }),
    });
  };
  const ready = remote !== undefined;
  // Once: the shell is made again for each vault opened.
  const applied = useRef(false);
  useEffect(() => {
    if (props.applying === undefined || !ready || applied.current) return;
    applied.current = true;
    applyChosen(props.applying);
  }, [props.applying, ready]);
  // The shell is made again for each vault, so an import belongs to the vault it runs in.
  const [importRun] = useState(createImportRun);
  const [openCanvases] = useState(createOpenCanvases);
  useConfirmLeavingWhileImporting(importRun);
  const whyRenameOff = useWhyRenamingOffIn(props.vault);
  /** Whether the note open goes by a title of its own (筆記標題), which 修改標題 edits. */
  const isTitled = useIsTitled(note);
  /**
   * 改名, 搬移到… and 刪除 for `open`, the first two off with why while renaming
   * is. For a note with a title of its own, 修改標題 and 改檔名… in place of 改名:
   * the title is in the note's text, which can be changed offline too. 修改紀錄
   * where the server tells what it needs.
   */
  const noteActions = (open: NotePath): CommandActions => {
    // Nothing to delete where the page says there is no such note.
    const deleting = mayBeThere(open) ? { deleteNote: () => setDeletingNote(open) } : {};
    const why = renamingOffInMenu(whyRenameOff(open));
    const rename = isCanvas(open)
      ? () => leavePage(() => setRenaming(open))
      : () => openNotes.editName(open);
    const renameItem = why === undefined ? rename : { off: why };
    const history =
      remote?.hasChangeHistory === true && hasHistory(open) && mayBeThere(open)
        ? { changeHistory: () => leavePage(() => opening.open(historyAt(open))) }
        : {};
    return {
      ...(isTitled && open === note
        ? { editNoteTitle: () => openNotes.editTitle(open), renameNoteFile: renameItem }
        : { renameNote: renameItem }),
      moveNote: why === undefined ? () => setMovingNote(open) : { off: why },
      ...history,
      ...deleting,
    };
  };
  const publishing = usePublishing(props.vault)?.shown;
  const canPublish = publishing !== undefined;
  const publish = usePublish(props.vault, note);
  /** Where the notes shown are published; none at all where nothing is. */
  const publishedAt = usePublishedAt(
    openNotes,
    canPublish
      ? panesOf(layout).flatMap((pane) => {
          const path = fileOf(shownIn(pane));
          return path !== undefined && isNote(path) ? [path] : [];
        })
      : [],
  );
  useReadPublishing(props.vault, remote?.online === true, publishedAt);
  const standings = useArticleStandings(props.vault, publishedAt, { openNotes, clock });
  /**
   * 發布… for `open`, or 更新網站上的文章… and 取消發布… once it is published, off with why
   * while it cannot be. Neither of those on a server from before it.
   */
  const publishActions = (open: NotePath): CommandActions => {
    const at = publishedAt.get(open);
    if (at === undefined) return {};
    const why = publish.underWay.has(open) ? "underWay" : whyRenamingOff(remote, open);
    const action = (says: typeof UPDATING_OFF, act: (path: NotePath) => Promise<void>) =>
      why === undefined ? () => void act(open) : { off: t(says[why]) };
    if (at === null) return { publishNote: action(PUBLISHING_OFF, publish.start) };
    return {
      ...(publishing?.updates === false
        ? {}
        : { updateArticle: action(UPDATING_OFF, publish.start) }),
      ...(publishing?.unpublishes === false
        ? {}
        : { unpublishArticle: action(UNPUBLISHING_OFF, publish.takeDown) }),
    };
  };
  const makeNote = useNewNote(props.vault);
  const makeCanvas = useNewCanvas(props.vault);
  const openToday = useOpenToday(clock);
  const openThisWeek = useOpenThisWeek(clock);
  const openThisMonth = useOpenThisMonth(clock);
  /**
   * 新增筆記, whichever note is open: on the folder page, in its folder;
   * elsewhere in the filter folder while the sidebar
   * is on the note list, closed or not, as the phone layout always is; at the
   * root while it is on the file tree, where the filter folder cannot be seen.
   */
  const showsList = phone || sidebarView === "notes";
  const newIn = onFolderPage ? folder : showsList ? filterFolder : undefined;
  const newNote = () => void makeNote(newIn);
  const folderToBrowse = onListPage ? filterFolder : undefined;
  /** What the commands do whatever is open; one left out cannot run now (commands.ts). */
  const actionsAnywhere: CommandActions = {
    // The phone layout has no sidebar.
    ...(phone ? {} : { toggleSidebar: toggleSidebarByHand }),
    quickSwitcher: openSwitcher,
    newNote,
    ...(phone ? {} : { newCanvas: () => void makeCanvas(newIn) }),
    // While tasks cannot be changed too: it says why.
    newTask: () => setAddingTask(true),
    today: () => leavePage(openToday),
    tasks: () => {
      if (!isOnTaskPage(panes.now())) opening.open({ kind: "tasks" });
    },
    week: () => leavePage(openThisWeek),
    month: () => leavePage(openThisMonth),
    // From the list page, the folder that is narrowed to. A computer has the file tree.
    ...(phone
      ? { browseFolders: () => opening.open({ kind: "folder", path: folderToBrowse ?? "" }) }
      : {}),
    commandPalette: () => setSwitching({ mode: "commands" }),
    print: () => window.print(),
    ...(remote === undefined ? {} : { offlineAccess: () => setSettingOfflineAccess(true) }),
    ...(readActivity === undefined
      ? {}
      : { activityLog: () => opening.open({ kind: "activity" }) }),
    ...(remote?.hasTrashPage === true ? { trash: () => opening.open({ kind: "trash" }) } : {}),
    switchVault: props.onSwitchVault,
    markProblem: () => setMarkingProblem(true),
    settings: () => opening.open({ kind: "settings" }),
    toggleTheme,
    version: () => setVersionOpen(true),
  };
  /** Every pane, from the left, those hidden too; and those on screen. */
  const allPanes = panesOf(layout);
  const { panes: places } = placesIn(layout, hidden);
  const onScreen = allPanes.filter((pane) => places.has(pane.id));
  /** The top bar at the right end of the window. */
  const lastTopBar = onScreen.findLast((pane) => places.get(pane.id)?.y === 0);
  const hiddenNow = phone ? [] : allPanes.filter((pane) => hidden.includes(pane.id));
  const several = !phone && allPanes.length > 1;
  const goToPane = (id: NodeId) => panes.change((last) => putInUse(last, id));
  /** Goes `by` panes on from the one in use, round the end; one hidden is back by that. */
  const goBy = (by: number) => () => {
    const all = panesOf(panes.now());
    const next = all.at((all.indexOf(inUse(panes.now())) + by) % all.length);
    if (next !== undefined) goToPane(next.id);
  };
  /** 向右分割: a second pane on what `pane` shows, a note's text from where it is scrolled to there. */
  const splitRight = (pane: Pane) => {
    const callOff = openNotes.shownIn(pane.id)?.nextBeginsAs(pane.id);
    if (!panes.openBeside(shownIn(pane), pane.id)) callOff?.();
  };
  /** What the commands for panes do for `pane`; none in the phone layout, which shows one. */
  const paneActions = (pane: Pane): CommandActions => ({
    ...(phone || !canSplitRight(shownIn(pane))
      ? {}
      : {
          splitRight: full ? { off: t(panesMessages.noRoomForOne) } : () => splitRight(pane),
        }),
    ...(several
      ? {
          nextPane: () => underNoDialog(goBy(1)),
          previousPane: () => underNoDialog(goBy(-1)),
          closePane: () => leavePage(() => panes.close(pane.id)),
        }
      : {}),
  });
  // Asked again as the text of a note changes: ⋯ lists 全部收合 once something can fold.
  useSyncExternalStore(openNotes.subscribe, () =>
    allPanes
      .filter(({ id }) => openNotes.shownIn(id)?.inPane(id)?.folding() !== undefined)
      .map(({ id }) => id)
      .join(" "),
  );
  /** Puts the focus on the page of the pane in use: in its note, the caret where it was, on its canvas, or else on the pane. */
  const goToPage = () => {
    const inPane = openNotes.shownIn(used.id)?.inPane(used.id);
    if (inPane !== undefined) {
      inPane.focus();
      return;
    }
    const pane = mainArea.current?.querySelector<HTMLElement>('.pane[data-used="true"]');
    // One that cannot be read has no canvas on its page.
    const page = pane?.querySelector<HTMLElement>(".canvas-pane") ?? pane;
    if (page !== null && page !== undefined) focusOnce(page);
  };
  /** What each command does for what `pane` shows. */
  const actionsIn = (pane: Pane): CommandActions => {
    const shown = fileOf(shownIn(pane));
    const open = shown !== undefined && (isNote(shown) || isCanvas(shown)) ? shown : undefined;
    // 變成任務或改期…, while the caret is on a checkbox of the note open.
    const inPane = open === undefined ? undefined : openNotes.get(open)?.inPane(pane.id);
    const lineTask = inPane?.chooseTask();
    return {
      ...actionsAnywhere,
      ...paneActions(pane),
      // The phone layout has no file tree, and what the tree does not list has no row.
      ...(phone || shown === undefined || !isListed(listed ?? [], shown)
        ? {}
        : { showInFileTree: () => underNoDialog(() => showInFileTree(shown)) }),
      ...(open === undefined ? {} : { ...noteActions(open), ...publishActions(open) }),
      ...inPane?.folding(),
      ...(lineTask === undefined ? {} : { lineTask }),
      ...offered.get(pane.id),
    };
  };
  /** Where the note `pane` shows is published, and how it stands. */
  const publishedIn = (pane: Pane): Published | undefined => {
    const shown = fileOf(shownIn(pane));
    const at = shown === undefined ? undefined : publishedAt.get(shown);
    if (shown === undefined || at === undefined || at === null) return undefined;
    const day = publishing?.articles.get(at.to)?.day;
    return {
      ...at,
      changed: standings.get(shown)?.changed,
      otherTitle: standings.get(shown)?.otherTitle,
      on: day === undefined || !isDay(day) ? undefined : dateLabel(day, localDay(clock.now())),
    };
  };
  const actions = actionsIn(used);
  useCommandShortcuts(actions);
  const syncStatus = (quiet: "dot" | "hidden" | undefined) => (
    <SyncStatus
      vaultName={props.vault.name}
      remote={remote}
      onAllowFolder={allowFolder}
      {...(props.onSignInAgain === undefined ? {} : { onSignInAgain: props.onSignInAgain })}
      onOpenFile={(path) => opening.open({ kind: "file", path })}
      {...(readActivity === undefined ? {} : { activity: { read: readActivity, now: clock.now } })}
      {...(quiet === undefined ? {} : { quiet })}
    />
  );
  const views = new Map(
    allPanes.map((pane, index) => [
      pane.id,
      <PaneView
        key={pane.id}
        pane={pane}
        used={pane === used}
        waits={waiting && pane !== used}
        shown={places.has(pane.id) && !onListPage}
        number={index + 1}
        total={allPanes.length}
        first={pane === onScreen[0]}
        actions={actionsIn(pane)}
        published={publishedIn(pane)}
        onOffer={offer}
        onOfferText={offerText}
        away={pane === used && readingAway.away}
        reading={reads && texts.get(pane.id)?.editing !== true}
        immersed={immersed}
        onReveal={reveal}
        where={
          !phone ? (
            <Breadcrumb onBrowse={browse} />
          ) : (
            !onListPage &&
            (writing ? <WritingTopBar onDone={text.end} /> : <PhoneTopBarStart page={phonePage} />)
          )
        }
        // Once, for the vault: in the last top bar.
        apart={
          !onListPage &&
          !writing &&
          pane === lastTopBar && (
            <>
              {hiddenNow.length > 0 && (
                <HiddenPanes
                  panes={hiddenNow.map((one) => ({ id: one.id, item: shownIn(one) }))}
                  onShow={goToPane}
                />
              )}
              {syncStatus(phone ? "hidden" : undefined)}
            </>
          )
        }
        folderPage={
          pane === used && (
            <FolderPage
              key={folder ?? ""}
              folder={folder}
              trail={trail}
              menuButton={moreButton}
              onNewNote={newNote}
              onDeleted={leaveDeleted}
            />
          )
        }
        onClose={several ? () => panes.close(pane.id) : undefined}
      />,
    ]),
  );
  return (
    <VaultContext value={props.vault}>
      <OpenCanvasesContext value={openCanvases}>
        <StoringProvider importRun={importRun}>
          <EmbeddedNotesProvider>
            <ShownSyncProvider remote={remote} clock={clock}>
              <SidebarWidthShell
                ref={shell}
                className="app-shell"
                data-sidebar={sidebarOpen ? "open" : "closed"}
                data-page={phone ? (onListPage ? "list" : phonePage.kind) : undefined}
                // How the sync stands at once, which the top bar waits to show: for tests, and for looking at the page.
                data-sync={remote === undefined ? undefined : syncStateOf(remote)._tag}
              >
                {onListPage && (
                  <ListTopBar
                    actions={actions}
                    filterFolder={filterFolder}
                    syncStatus={syncStatus("dot")}
                  />
                )}
                {/* ☰ belongs to the sidebar while that is open, and to the top bar otherwise. It is one
              button outside both, so it keeps its place and the focus, and is the first Tab stop. */}
                {!phone && (
                  <button
                    type="button"
                    className="top-bar-button sidebar-toggle"
                    aria-label={t(sidebarMessages.label)}
                    title={withShortcut(commandTitle("toggleSidebar"), "toggleSidebar")}
                    aria-expanded={sidebarOpen}
                    data-immersed={immersed && !sidebarOpen}
                    onClick={toggleSidebarByHand}
                    onFocus={reveal}
                  >
                    <SidebarIcon />
                  </button>
                )}
                <OfferPageMenuContext value={offerPageMenu}>
                  <PanesArea area={mainArea} covered={onListPage} views={views} />
                </OfferPageMenuContext>
                {/* Right after the panes, for Tab to go from what a notice is about to the notice. */}
                <NoticeArea notices={notices} immersed={immersed} />
                <DropImport>
                  {/* Not an <aside>: in the phone layout it is the page itself. */}
                  <div
                    ref={listPage}
                    role={phone ? "main" : "complementary"}
                    className={phone ? "phone-page list-page" : "sidebar"}
                    hidden={!phone && !sidebarOpen}
                  >
                    {phone && <h1 className="visually-hidden">{t(noteListMessages.label)}</h1>}
                    {!phone && (
                      <div className="sidebar-head">
                        <div className="sidebar-title">
                          <VaultMenu vaultName={props.vault.name} actions={actions} />
                        </div>
                        <SearchEntry onOpen={openSwitcher} />
                        <TodayEntry clock={clock} />
                        <TasksEntry />
                        {sidebarView === "folders" && (
                          <RecentlyModifiedEntry
                            ref={switchView}
                            onBack={() => showInSidebar("notes")}
                          />
                        )}
                      </div>
                    )}
                    {!showsList ? (
                      <div className="sidebar-body">
                        <FileTree
                          ref={fileTree}
                          folders={expandedFolders}
                          shown={sidebarOpen}
                          onGoToPage={goToPage}
                          reveal={folder}
                        />
                      </div>
                    ) : (
                      <NoteList
                        filterFolder={filterFolder}
                        onFilter={choose}
                        leftPlace={phone ? leftPlace : undefined}
                      />
                    )}
                    {!phone && (
                      <div className="sidebar-foot">
                        <NewNoteEntry onNewNote={newNote} />
                        {sidebarView === "notes" && (
                          <BrowseFoldersEntry
                            ref={switchView}
                            onBrowse={() => showInSidebar("folders")}
                          />
                        )}
                      </div>
                    )}
                  </div>
                </DropImport>
                {!phone && sidebarOpen && <SidebarEdge />}
                {phone && (
                  <PaneProvider value={used}>
                    <PhoneBar
                      actions={actions}
                      published={publishedIn(used)}
                      pageMenu={() => pageMenus.get(used.id)}
                      moreButton={moreButton}
                      reads={reads}
                      onWrite={text?.begin}
                      writing={writing}
                      immersed={immersed}
                      away={readingAway.away}
                      onReveal={reveal}
                    />
                  </PaneProvider>
                )}
              </SidebarWidthShell>
            </ShownSyncProvider>
            <QuickSwitcher
              opening={switching}
              commands={actions}
              onClose={() => setSwitching(undefined)}
            />
            <TaskDrag />
            {publish.dialog}
            {addingTask && <QuickAdd clock={clock} onClose={() => setAddingTask(false)} />}
            {/* The dialog gives the focus back to where 搬移到… started: ⋯, or the editor. */}
            <MoveEntryDialog moving={movingNote} onEnd={() => setMovingNote(undefined)} />
            {renaming !== undefined && (
              <RenameDialog path={renaming} onEnd={() => setRenaming(undefined)} />
            )}
            {deletingNote !== undefined && (
              <DeleteFileDialog path={deletingNote} onEnd={() => setDeletingNote(undefined)} />
            )}
            {remote !== undefined && settingOfflineAccess && (
              <OfflineAccessDialog
                vaultName={props.vault.name}
                current={remote.offlineAccess}
                canSyncToFolder={remote.syncToFolder !== undefined}
                onApply={applyOfflineAccess}
                onClose={() => setSettingOfflineAccess(false)}
              />
            )}
            {markingProblem &&
              (remote === undefined ? (
                <MarkProblemInFileDialog
                  onDownload={(words) => void downloadDiagnostics(words)}
                  onClose={() => setMarkingProblem(false)}
                />
              ) : (
                <MarkProblemDialog
                  offline={!remote.online}
                  refused={remote.trouble !== undefined}
                  onMark={diagnostics.mark}
                  onClose={() => setMarkingProblem(false)}
                />
              ))}
            {versionOpen && <VersionView onClose={() => setVersionOpen(false)} />}
            {remote !== undefined && stopping !== undefined && (
              <StopSyncDialog
                folder={remote.localFolder ?? props.vault.name}
                vaultName={props.vault.name}
                next={offlineAccessLabel(stopping)}
                unsent={remote.online ? 0 : remote.pending}
                onStop={() => stopSync(stopping)}
                onClose={() => setStopping(undefined)}
              />
            )}
            {nonEmpty !== undefined && (
              <LocalCopyFolderDialog
                picked={nonEmpty.picked}
                vaultName={props.vault.name}
                onUpload={() => {
                  setNonEmpty(undefined);
                  void nonEmpty.upload?.().then((uploaded) =>
                    match(uploaded, {
                      Ok: ({ value }) => onSwitch?.(value),
                      Err: folderFailed,
                    }),
                  );
                }}
                onPickOther={() => {
                  setNonEmpty(undefined);
                  if (remote?.syncToFolder !== undefined) pickFolder(remote.syncToFolder);
                }}
                onClose={() => setNonEmpty(undefined)}
              />
            )}
          </EmbeddedNotesProvider>
        </StoringProvider>
      </OpenCanvasesContext>
    </VaultContext>
  );
};

/** ☰: three lines, 16px, 1.5 stroke with round caps (Icons in docs/design-system.md). */
const SidebarIcon = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" strokeWidth="1.5" strokeLinecap="round" />
  </svg>
);
