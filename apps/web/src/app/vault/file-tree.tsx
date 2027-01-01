import {
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  canOpen,
  childPath,
  folderOf,
  folderAt,
  foldersAbove,
  isWithin,
  nameOf,
  type NotePath,
  type VaultEntry,
} from "@kushi/core/core/vault/index.ts";
import { isShortcut } from "../../editor/view/index.ts";
import { useCurrentEntry, useOpenBeside } from "../panes/panes.tsx";
import type { UnsyncedReason } from "@kushi/core/sync/index.ts";
import { PaneLink } from "../panes/pane-link.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { reasonLabel } from "../shell/sync-state.ts";
import { LinkedTaskButton } from "../tasks/linked-task-button.tsx";
import { type LinkedTaskOf, useLinkedTaskOf } from "../tasks/linked-tasks.ts";
import { menuPointFor, useMenuOnRelease } from "../shell/point-menu.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { EntryMenu, type MenuAt, type MenuTarget } from "./entry-menu.tsx";
import { menuGroups } from "./menu-items.ts";
import { DeleteDialog } from "./delete-dialog.tsx";
import { aboutFile, aboutFolder, type DeleteQuestion } from "./delete-question.ts";
import { type DeleteTarget, type Trash, useDeleteEntry, useTrash } from "./deleting.ts";
import { DropLabel, type DropPlace, useDropTarget } from "./drop-import.tsx";
import { FileName } from "./file-name.tsx";
import { type ExpandedFolders, isListed } from "./expanded-folders.ts";
import { moveFolder } from "./folder-motion.ts";
import { MoveEntryDialog } from "./move-dialog.tsx";
import { ConvertDialog } from "./convert-dialog.tsx";
import { useToWebp } from "./to-webp.ts";
import { useMoveEntry } from "./moving.ts";
import { useNotices } from "../notice/notices.ts";
import { useNewFolder } from "./new-folder.ts";
import { useNewCanvas, useNewNote } from "./new-note.ts";
import { useMoves, useMovesUnderWay, useShownPath } from "./moves.ts";
import { MovingMark } from "./moving-mark.tsx";
import {
  renamingOffInMenu,
  showRenamingOff,
  useRemoteStatus,
  useWhyRenamingOff,
} from "./remote-status.ts";
import { RenameBox } from "./rename-box.tsx";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { folderMessages } from "./folder.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { fileNameMessages } from "./file-names.messages.ts";

/** A row on screen: an entry whose folders above are all open. */
type Row = {
  readonly entry: VaultEntry;
  /** The folder it is in; undefined at the top. */
  readonly parent: NotePath | undefined;
};

/** The rows on screen, top to bottom. */
const visibleRows = (
  entries: readonly VaultEntry[],
  expanded: ReadonlySet<string>,
  parent?: NotePath,
): Row[] =>
  entries.flatMap((entry) => [
    { entry, parent },
    ...(entry.kind === "folder" && expanded.has(entry.path)
      ? visibleRows(entry.children, expanded, entry.path)
      : []),
  ]);

/**
 * Rows that can be the tree's Tab stop: folders, notes and canvases. Other files are
 * reached with the arrow keys only.
 */
const canTabTo = (entry: VaultEntry): boolean => entry.kind === "folder" || canOpen(entry.path);

/**
 * A file the last sync to the folder on this computer left unsynced: a warn
 * triangle named 沒同步, saying why on hover.
 */
const UnsyncedMark = (props: { readonly reason: UnsyncedReason }) => (
  <span
    role="img"
    aria-label={t(folderMessages.unsynced)}
    title={t(folderMessages.unsyncedWhy, { reason: reasonLabel(props.reason) })}
    className="file-tree-unsynced"
  >
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2.5 14.5 13.5h-13z" />
      <path d="M8 6.5v3M8 11.5v.01" />
    </svg>
  </span>
);

/** A file's name in its row, with the mark when it did not sync, or is being renamed or moved. */
const FileRowName = (props: {
  readonly name: string;
  readonly unsynced: UnsyncedReason | undefined;
  readonly path: NotePath;
  /** Whether it is being renamed or moved. */
  readonly isMoving: boolean;
}) =>
  props.unsynced === undefined && !props.isMoving ? (
    <FileName name={props.name} />
  ) : (
    <>
      <span className="file-tree-name">
        <FileName name={props.name} />
      </span>
      {props.unsynced !== undefined && <UnsyncedMark reason={props.unsynced} />}
      <MovingMark path={props.path} />
    </>
  );

/**
 * Where a row's text starts: after the column the folders' chevrons are in,
 * each level 1.25em further in (FileTree in docs/design-system.md).
 */
const indent = (depth: number) => ({
  paddingInlineStart: `calc(var(--space-2) + var(--file-tree-chevron) + ${depth * 1.25}em)`,
});

/** With one, Enter on a link is the browser's: another tab or window. */
const hasModifier = (event: KeyboardEvent): boolean =>
  event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

type LevelProps = {
  readonly entries: readonly VaultEntry[];
  readonly depth: number;
  readonly current: NotePath | undefined;
  /** The files the panes not in use have open. */
  readonly openBeside: ReadonlySet<NotePath>;
  readonly expanded: ReadonlySet<string>;
  /** The one row in the Tab order (roving tabindex). */
  readonly tabStop: NotePath | undefined;
  readonly toggle: (path: NotePath) => void;
  /** Gives each folder's group of rows an id, for `aria-owns`. */
  readonly groupId: (path: NotePath) => string;
  /** The file being renamed, its row a box with its name. */
  readonly renaming: NotePath | undefined;
  /** Renaming `path` ends: see `RenameBox`. */
  readonly endRenaming: (path: NotePath, name: string | undefined, refocus: boolean) => void;
  /** The folder these entries are in; undefined at the top. */
  readonly parent: NotePath | undefined;
  /** Where a new folder is being named, its box first there. */
  readonly newFolder: NewFolder | undefined;
  /** Naming the new folder ends: see `RenameBox`. */
  readonly endNewFolder: (name: string | undefined, refocus: boolean) => Promise<boolean>;
  /** Opens the row's menu (右鍵選單) for `entry`. */
  readonly openMenu: (entry: VaultEntry, event: MouseEvent<HTMLElement>) => void;
  /** The folder files dragged in from the computer would be imported into, lit with what is in it. */
  readonly dropFolder: NotePath | undefined;
  /** The task a folder is linked to (連結目錄), whose box is after its name. */
  readonly linkedTaskOf: LinkedTaskOf;
  /** Why each file the last sync to a folder on this computer left unsynced did not sync, by path. */
  readonly unsynced: ReadonlyMap<string, UnsyncedReason>;
  /** What each is shown as (`useShownPath`), and whether it is itself being renamed or moved. */
  readonly shownPath: (path: NotePath) => NotePath;
  readonly isMoving: (path: NotePath) => boolean;
};

/** A new folder being named in `in` (the root when undefined), before it is made. */
type NewFolder = { readonly in: NotePath | undefined };

const Entries = (props: LevelProps) => (
  <>
    {props.newFolder !== undefined && props.newFolder.in === props.parent && (
      <li role="none">
        <RenameBox
          name={t(fileNameMessages.folder)}
          wholeName
          naming="new"
          others={props.entries.map((entry) => entry.name)}
          style={indent(props.depth)}
          onEnd={props.endNewFolder}
        />
      </li>
    )}
    <EntryRows {...props} />
  </>
);

const EntryRows = (props: LevelProps) =>
  props.entries.map((entry) => {
    // By its new name while it is renamed, though it is not there yet.
    const name = nameOf(props.shownPath(entry.path));
    const shared = {
      "data-entry-path": entry.path,
      "aria-level": props.depth + 1,
      title: name,
      style: indent(props.depth),
    };
    const tabIndex = entry.path === props.tabStop ? 0 : -1;
    if (entry.path === props.renaming) {
      const others = props.entries.filter((other) => other !== entry).map((other) => other.name);
      return (
        <li key={entry.path} role="none">
          <RenameBox
            name={entry.name}
            wholeName={entry.kind === "folder"}
            others={others}
            style={indent(props.depth)}
            onEnd={(typed, refocus) => props.endRenaming(entry.path, typed, refocus)}
          />
        </li>
      );
    }
    if (entry.kind === "folder") {
      const open = props.expanded.has(entry.path);
      const linked = props.linkedTaskOf(entry.path);
      const boxId = linked && `${props.groupId(entry.path)}-task`;
      return (
        <li
          key={entry.path}
          role="none"
          className={entry.path === props.dropFolder ? "file-tree-drop-target" : undefined}
        >
          <span
            {...shared}
            role="treeitem"
            className="file-tree-row file-tree-folder"
            tabIndex={tabIndex}
            // The box in it has a name of its own, told as what describes the row.
            aria-label={linked && name}
            aria-describedby={boxId}
            aria-expanded={open}
            aria-owns={open ? props.groupId(entry.path) : undefined}
            onClick={() => props.toggle(entry.path)}
            onContextMenu={(event) => props.openMenu(entry, event)}
          >
            <ChevronRightIcon />
            <span className="file-tree-name">{name}</span>
            <MovingMark path={entry.path} />
            {linked !== undefined && boxId !== undefined && (
              // A Tab stop only with its row: the tree is one, and this the next.
              <LinkedTaskButton linked={linked} id={boxId} tabIndex={tabIndex} />
            )}
          </span>
          {open && (
            <ul role="group" id={props.groupId(entry.path)} className="file-tree-level">
              <Entries
                {...props}
                entries={entry.children}
                depth={props.depth + 1}
                parent={entry.path}
              />
            </ul>
          )}
        </li>
      );
    }
    const unsynced = props.unsynced.get(entry.path);
    const isMoving = props.isMoving(entry.path);
    const marked = unsynced === undefined && !isMoving ? undefined : "file-tree-row-marked";
    return (
      <li key={entry.path} role="none">
        {canOpen(entry.path) ? (
          <PaneLink
            {...shared}
            item={{ kind: "file", path: entry.path }}
            role="treeitem"
            className={["file-tree-row", marked].filter(Boolean).join(" ")}
            tabIndex={tabIndex}
            aria-current={entry.path === props.current ? "page" : undefined}
            data-open-beside={props.openBeside.has(entry.path) ? "" : undefined}
            onContextMenu={(event) => props.openMenu(entry, event)}
          >
            <FileRowName name={name} unsynced={unsynced} path={entry.path} isMoving={isMoving} />
          </PaneLink>
        ) : (
          // Listed so the tree shows the whole vault, but it cannot be opened
          // yet: the arrow keys stop on it, Tab never does.
          <span
            {...shared}
            role="treeitem"
            aria-disabled
            tabIndex={-1}
            className={["file-tree-row file-tree-other", marked].filter(Boolean).join(" ")}
            aria-current={entry.path === props.current ? "page" : undefined}
            onContextMenu={(event) => props.openMenu(entry, event)}
          >
            <FileRowName name={name} unsynced={unsynced} path={entry.path} isMoving={isMoving} />
          </span>
        )}
      </li>
    );
  });

/** What the shell does to the file tree from outside it. */
export type FileTreeHandle = {
  /** Focuses the row of `path`, scrolled into view; its folders above are open by now. */
  readonly focusRow: (path: NotePath) => void;
  /** The same for the file open: a row out of sight comes to the middle, with those around it. */
  readonly focusCurrent: (path: NotePath) => void;
};

/**
 * Brings `row` into sight in what it scrolls in: nowhere when it is there
 * whole, just enough when it is there in part, and to the middle when it is
 * not, for what is around it to be seen too.
 */
const bringIntoSight = (row: HTMLElement): void => {
  const scroller = row.closest(".sidebar-body");
  if (scroller === null) return;
  const sight = scroller.getBoundingClientRect();
  const { top, bottom, height } = row.getBoundingClientRect();
  const above = top - sight.top;
  const below = bottom - sight.bottom;
  if (above >= 0 && below <= 0) return;
  const outside = above <= -height || below >= height;
  // Not `scrollIntoView`: in Chromium the next Tab would start from the row, though it has no focus.
  scroller.scrollTop += outside ? above - (sight.height - height) / 2 : above < 0 ? above : below;
};

/** What the tree shows until the vault is first listed. */
const NOTHING_LISTED: readonly VaultEntry[] = [];

/**
 * The file tree (目錄樹) in the sidebar, an ARIA tree: folders open and close
 * on click or with the arrow keys and are remembered for each vault; notes
 * open on click or Enter; other files are only listed. Any file or folder
 * is renamed in place, from F2 or its menu (右鍵選單), and moved to another
 * folder from its menu (搬移到…), a folder with everything in it and
 * staying open if it was. Either is deleted from its menu or with Delete
 * (⌘⌫ on Apple platforms), once confirmed, a folder with everything in it.
 * A folder is made from the menu of a folder or of the blank space
 * (新增目錄), named in place first. It shows the vault as last listed
 * (`VaultListing`), with a box after each folder a task is linked to
 * (`LinkedTaskButton`), and with the `folders` open that the shell keeps while the
 * note list shows instead (`useExpandedFolders`). It scrolls to the row of
 * the file open, once for each, as that is opened or the tree comes to show.
 */
export const FileTree = (props: {
  readonly ref?: Ref<FileTreeHandle>;
  readonly folders: ExpandedFolders;
  /** Whether it is on screen: the sidebar is open. */
  readonly shown: boolean;
  /** Goes to the page of the file open, from Enter on its row. */
  readonly onGoToPage: () => void;
  /** The folder the address names, open by now: its row gets the focus once it is on screen. */
  readonly reveal?: NotePath | undefined;
  /** `from`, a file or a folder, moved to `to` from the tree, even if it no longer shows by then. */
  readonly onMoved: (from: NotePath, to: NotePath) => void;
}) => {
  const { expanded, toggle, expand, moved: foldersMoved } = props.folders;
  const vault = useVault();
  const listing = useVaultListing();
  const current = useCurrentEntry();
  const openBeside = useOpenBeside();
  const listed = useSyncExternalStore(listing.subscribe, listing.tree);
  const entries = listed ?? NOTHING_LISTED;
  const [active, setActive] = useState<string | undefined>(undefined);
  const remoteView = useRemoteStatus(vault);
  const whyOff = useWhyRenamingOff();
  const shownPath = useShownPath();
  const underWay = useMovesUnderWay();
  const linkedTaskOf = useLinkedTaskOf();
  const unsynced = new Map(
    (remoteView?.unsynced ?? []).map((file): [string, UnsyncedReason] => [file.path, file.reason]),
  );
  const treeRef = useRef<HTMLUListElement>(null);
  const idPrefix = useId();
  const moveEntry = useMoveEntry();
  const newNote = useNewNote(vault);
  const newCanvas = useNewCanvas(vault);
  const phone = usePhoneLayout();
  const makeFolder = useNewFolder();
  const notices = useNotices();
  const [renaming, setRenaming] = useState<NotePath | undefined>(undefined);
  const [newFolder, setNewFolder] = useState<NewFolder | undefined>(undefined);
  const [menu, setMenu] = useState<MenuAt | undefined>(undefined);
  /** The menu open as the focus was put somewhere else: closing, it does not give it back. */
  const leftMenu = useRef<MenuAt | undefined>(undefined);
  /** Opens a menu, once the button is released where the browser asks for it on the press. */
  const onRelease = useMenuOnRelease();
  /** The row to focus once it is on screen: after renaming from the keyboard. */
  const focusNext = useRef<NotePath | undefined>(undefined);
  const navRef = useRef<HTMLElement>(null);
  const rows = visibleRows(entries, expanded);
  const onScreen = (path: string | undefined) =>
    rows.find((row) => row.entry.path === path && canTabTo(row.entry));
  const tabStop = (onScreen(active) ?? onScreen(current) ?? rows.find((row) => canTabTo(row.entry)))
    ?.entry.path;

  const rowElement = (path: string | undefined) =>
    Array.from(treeRef.current?.querySelectorAll<HTMLElement>("[data-entry-path]") ?? []).find(
      (element) => element.dataset["entryPath"] === path,
    );

  /** Opens the folder at `path`, or closes it when open, by a click or a key: what is in it is seen to come or go. */
  const toggleByHand = (path: NotePath) => moveFolder(rowElement(path), () => toggle(path));

  /** Whether focus is somewhere other than the tree or nowhere (the page itself). */
  const focusMovedOn = () => {
    const focused = document.activeElement;
    return (
      focused !== null &&
      focused !== document.body &&
      !(treeRef.current?.contains(focused) ?? false)
    );
  };

  const focusRow = (path: string | undefined) => {
    const target = rowElement(path);
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  };
  useImperativeHandle(props.ref, () => ({
    focusRow,
    focusCurrent: (path) => {
      const row = rowElement(path);
      // Being renamed, it is a box, which keeps the focus and what is typed.
      if (row === undefined) return;
      // The menu tells it is closed only later, and would take the focus back to its row.
      leftMenu.current = menu;
      // Said with a ring even after a click in the note: it is a key or a command that brings it here.
      row.focus({ preventScroll: true, focusVisible: true });
      bringIntoSight(row);
    },
  }));

  const moves = useMoves();
  /** Where the file last scrolled to is now, renamed and moved since or not: from then on the person scrolls. */
  const scrolledTo = useRef<(() => NotePath) | undefined>(undefined);
  const inSightNext = props.shown ? current : undefined;
  useEffect(() => {
    if (scrolledTo.current?.() === inSightNext) return;
    // A note just made is there once the vault is listed again.
    if (inSightNext !== undefined && !isListed(entries, inSightNext)) return;
    scrolledTo.current = inSightNext === undefined ? undefined : moves.follow(inSightNext);
    // None in a folder closed by hand, which stays closed.
    const row = rowElement(inSightNext);
    if (row !== undefined) bringIntoSight(row);
  });

  const { reveal } = props;
  useEffect(() => {
    if (reveal !== undefined) focusNext.current = reveal;
  }, [reveal]);

  // A row to focus may only show after a listing: focus it once it does,
  // unless the person has put focus somewhere else meanwhile (the editor,
  // to go on typing), where it stays.
  useEffect(() => {
    const path = focusNext.current;
    if (path === undefined) return;
    if (focusMovedOn()) {
      focusNext.current = undefined;
      return;
    }
    if (rowElement(path) === undefined) return;
    focusNext.current = undefined;
    focusRow(path);
  });

  const startRenaming = (path: NotePath) => {
    setMenu(undefined);
    const off = whyOff(path);
    if (off !== undefined) {
      showRenamingOff(notices, off);
      return;
    }
    setRenaming(path);
  };

  /**
   * Once `from` has moved to `to`: a folder open there stays open, with the
   * folders in it, and the shell is told, for what it keeps by path.
   */
  const followMove = (from: NotePath, to: NotePath) => {
    foldersMoved(from, to);
    props.onMoved(from, to);
  };

  /**
   * Ends renaming `from`: to `name` (undefined to leave it as it is). Ended
   * from the keyboard, focus goes back to the row, under its new name.
   */
  const endRenaming = (from: NotePath, name: string | undefined, refocus: boolean) => {
    setRenaming(undefined);
    const to = name === undefined ? from : childPath(folderOf(from), name);
    // Under its new name, the row is on screen once the vault is listed again.
    if (refocus) focusNext.current = to;
    if (to === from) return;
    void moveEntry(from, to, { onMoved: () => followMove(from, to) }).then((moved) => {
      if (moved || !refocus) return;
      focusNext.current = undefined;
      focusRow(from);
    });
  };

  /** Starts naming a new folder in `folder` (the root when undefined), which opens. */
  const startNewFolder = (folder: NotePath | undefined) => {
    setMenu(undefined);
    setRenaming(undefined);
    if (folder !== undefined) expand([folder]);
    setNewFolder({ in: folder });
  };

  /** 新增筆記 in `folder` (the root when undefined), the folders above the note open. */
  const startNewNote = (folder: NotePath | undefined) => {
    setMenu(undefined);
    void newNote(folder, (path) => expand(foldersAbove(path)));
  };

  /** 新增 Canvas there, as `startNewNote`. */
  const startNewCanvas = (folder: NotePath | undefined) => {
    setMenu(undefined);
    void newCanvas(folder, (path) => expand(foldersAbove(path)));
  };

  /**
   * Ends naming the new folder: makes it under `name` (undefined to make
   * nothing), opens it and, ended from the keyboard, focuses its row. Taken
   * outside Kushi meanwhile, the vault is listed again and the box stays,
   * saying the name is taken: resolves to false then.
   */
  const endNewFolder = async (name: string | undefined, refocus: boolean): Promise<boolean> => {
    const folder = newFolder?.in;
    if (name === undefined) {
      setNewFolder(undefined);
      if (refocus) focusRow(folder ?? tabStop);
      return true;
    }
    const path = childPath(folder, name);
    const made = await makeFolder(path);
    // Taken outside Kushi meanwhile: the box stays, the name said taken once listed.
    if (made !== "taken") setNewFolder(undefined);
    if (made === "made") {
      if (refocus) focusNext.current = path;
      expand([path]);
    } else if (made === "notMade" && refocus) focusRow(folder ?? tabStop);
    await listing.list();
    return made !== "taken";
  };

  /** The entry the move dialog (搬移到…) is open for. */
  const [moving, setMoving] = useState<NotePath | undefined>(undefined);

  /**
   * Once `from` has moved to `to` (搬移到…): a folder open there stays open,
   * the folders above it open, so its row is on screen, and focus goes there.
   */
  const revealMoved = (from: NotePath, to: NotePath) => {
    followMove(from, to);
    focusNext.current = to;
    expand(foldersAbove(to));
  };

  const startMoving = (path: NotePath) => {
    setMenu(undefined);
    const off = whyOff(path);
    if (off !== undefined) {
      showRenamingOff(notices, off);
      return;
    }
    setMoving(path);
  };

  const trash = useTrash();
  const deleteEntry = useDeleteEntry();
  /** What the dialog asks about before deleting it, as it was when the dialog opened. */
  const [deleting, setDeleting] = useState<
    { readonly target: DeleteTarget; readonly question: DeleteQuestion } | undefined
  >(undefined);

  const startDeleting = (path: NotePath) => {
    setMenu(undefined);
    const folder = folderAt(entries, path);
    setDeleting(
      folder === undefined
        ? { target: { kind: "file", path }, question: aboutFile(path) }
        : { target: { kind: "folder", path }, question: aboutFolder(folder) },
    );
  };

  /**
   * Ends the dialog about `target`, focus back on its row. Confirmed
   * (`confirmed`, the trash it goes to), deletes it; once it is off the
   * tree, focus goes to the row after it and what is in it, or before it
   * when there is none.
   */
  const endDeleting = (target: DeleteTarget, confirmed: Trash | undefined) => {
    setDeleting(undefined);
    focusRow(target.path);
    if (confirmed === undefined) return;
    const index = rows.findIndex((row) => row.entry.path === target.path);
    const after = rows.slice(index).find((row) => !isWithin(row.entry.path, target.path));
    const next = after ?? rows[index - 1];
    void deleteEntry(confirmed, target, () => {
      focusNext.current = next?.entry.path;
    });
  };

  const toWebp = useToWebp();
  const [converting, setConverting] = useState<NotePath | undefined>(undefined);

  const startConverting = (path: NotePath) => {
    setMenu(undefined);
    setConverting(path);
  };

  /**
   * The folder a drag over `element` would import into: the folder whose
   * row it is over, the folder a file's row is in, the root on blank space;
   * and how far down the nav that folder's row is, for the label.
   */
  const dropPlaceAt = (element: EventTarget): DropPlace => {
    const row = element instanceof Element ? element.closest("[data-entry-path]") : null;
    const path = row instanceof HTMLElement ? row.dataset["entryPath"] : undefined;
    const here = rows.find((candidate) => candidate.entry.path === path);
    const folder = here?.entry.kind === "folder" ? here.entry.path : here?.parent;
    const folderRow = folder === undefined ? undefined : rowElement(folder);
    return { folder, top: folderRow?.offsetTop ?? 0 };
  };

  /** The folder an import goes into opens at once, so what comes in is on screen. */
  const openImported = (target: NotePath | undefined) => {
    if (target === undefined) return;
    expand([...foldersAbove(target), target]);
  };
  const { dropAt, handlers } = useDropTarget({ placeAt: dropPlaceAt, onImport: openImported });

  const menuGroupsFor = (target: MenuTarget) =>
    menuGroups(target, {
      newNote: startNewNote,
      newCanvas: phone ? undefined : startNewCanvas,
      newFolder: startNewFolder,
      rename: startRenaming,
      move: startMoving,
      deleteEntry: startDeleting,
      convert: toWebp.isOffered() ? startConverting : undefined,
      renamingOff: renamingOffInMenu(whyOff(target.kind === "root" ? undefined : target.path)),
    });

  const openMenuAt = (at: MenuAt, buttons: number) => onRelease(buttons, () => setMenu(at));

  /**
   * The menu of the blank space, which acts on the root. With no item in
   * it, the browser's own menu comes as usual.
   */
  const onBlankContextMenu = (event: MouseEvent<HTMLElement>) => {
    if (event.target !== navRef.current && event.target !== treeRef.current) return;
    const target: MenuTarget = { kind: "root" };
    if (menuGroupsFor(target).every((group) => group.length === 0)) return;
    event.preventDefault();
    openMenuAt({ target, x: event.clientX, y: event.clientY }, event.buttons);
  };

  /** Enter was pressed on the row of the file open, and is not released yet. */
  const enterPressed = useRef(false);

  // The keys of the ARIA tree pattern, and the tree's shortcuts; Enter on a note is the link's own.
  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event;
    if (!(target instanceof HTMLElement)) return;
    const row = target.closest<HTMLElement>("[data-entry-path]");
    const focused = row?.dataset["entryPath"];
    const index = rows.findIndex((each) => each.entry.path === focused);
    const here = rows[index];
    if (here === undefined) return;
    const { entry } = here;
    const isOpenFolder = entry.kind === "folder" && expanded.has(entry.path);
    const keys: Record<string, (() => void) | undefined> = {
      ArrowDown: () => focusRow(rows[index + 1]?.entry.path),
      ArrowUp: () => focusRow(rows[index - 1]?.entry.path),
      Home: () => focusRow(rows[0]?.entry.path),
      End: () => focusRow(rows.at(-1)?.entry.path),
      ArrowRight:
        entry.kind !== "folder"
          ? undefined
          : isOpenFolder
            ? () =>
                focusRow(
                  rows[index + 1]?.parent === entry.path ? rows[index + 1]?.entry.path : undefined,
                )
            : () => toggleByHand(entry.path),
      ArrowLeft: isOpenFolder ? () => toggleByHand(entry.path) : () => focusRow(here.parent),
      Enter:
        entry.kind === "folder"
          ? () => toggleByHand(entry.path)
          : // Its link leads to where the app is already, and would leave the focus here.
            // On the key's release, or held down it would go on in the note, as blank lines.
            entry.path === current && !hasModifier(event)
            ? () => {
                if (!event.repeat) enterPressed.current = true;
              }
            : undefined,
    };
    const shortcut = isShortcut("renameEntry", event.nativeEvent)
      ? () => startRenaming(entry.path)
      : isShortcut("deleteEntry", event.nativeEvent)
        ? () => startDeleting(entry.path)
        : undefined;
    // On the box in a row, ← goes back to the row, and only what goes to other rows is the tree's.
    const onBox: Record<string, (() => void) | undefined> = {
      ArrowDown: keys["ArrowDown"],
      ArrowUp: keys["ArrowUp"],
      Home: keys["Home"],
      End: keys["End"],
      ArrowLeft: () => focusRow(entry.path),
    };
    const action = row === target ? (shortcut ?? keys[event.key]) : onBox[event.key];
    if (action === undefined) return;
    event.preventDefault();
    action();
  };

  return (
    <nav
      ref={navRef}
      className="file-tree"
      aria-label={t(folderMessages.tree)}
      data-drop-target={dropAt !== undefined && dropAt.folder === undefined ? "" : undefined}
      {...handlers}
      onContextMenu={onBlankContextMenu}
    >
      {dropAt !== undefined && <DropLabel at={dropAt} />}
      <ul
        ref={treeRef}
        role="tree"
        aria-label={t(folderMessages.tree)}
        className="file-tree-level"
        onKeyDown={onKeyDown}
        onKeyUp={(event) => {
          if (event.key !== "Enter" || !enterPressed.current) return;
          enterPressed.current = false;
          props.onGoToPage();
        }}
        onBlur={() => {
          enterPressed.current = false;
        }}
        onFocus={(event) => {
          // The Tab stop stays on the last folder or note focused.
          if (!(event.target instanceof HTMLElement)) return;
          const path = event.target.closest<HTMLElement>("[data-entry-path]")?.dataset["entryPath"];
          if (onScreen(path) !== undefined) setActive(path);
        }}
      >
        <Entries
          entries={entries}
          depth={0}
          current={current}
          openBeside={openBeside}
          expanded={expanded}
          tabStop={tabStop}
          toggle={toggleByHand}
          groupId={(path) => `${idPrefix}-${rows.findIndex((row) => row.entry.path === path)}`}
          renaming={renaming}
          endRenaming={endRenaming}
          parent={undefined}
          newFolder={newFolder}
          endNewFolder={endNewFolder}
          dropFolder={dropAt?.folder}
          unsynced={unsynced}
          shownPath={shownPath}
          isMoving={(path) => underWay.some(({ from }) => from === path)}
          linkedTaskOf={linkedTaskOf}
          openMenu={(entry, event) => {
            event.preventDefault();
            openMenuAt(
              {
                target: { kind: entry.kind === "folder" ? "folder" : "file", path: entry.path },
                ...menuPointFor(event, event.currentTarget),
              },
              event.buttons,
            );
          }}
        />
      </ul>
      <EntryMenu
        at={menu}
        groups={menu === undefined ? [] : menuGroupsFor(menu.target)}
        onClose={(target) => {
          setMenu(undefined);
          if (menu !== undefined && menu === leftMenu.current) return;
          focusRow(target.kind === "root" ? tabStop : target.path);
        }}
      />
      <MoveEntryDialog
        moving={moving}
        onEnd={() => setMoving(undefined)}
        onMoved={revealMoved}
        // Back on its row, where 搬移到… started.
        onNotMoved={focusRow}
        onClose={focusRow}
      />
      {deleting !== undefined && (
        <DeleteDialog
          question={deleting.question}
          explanation={trash.explanation}
          onDelete={() => endDeleting(deleting.target, trash)}
          onCancel={() => endDeleting(deleting.target, undefined)}
        />
      )}
      {converting !== undefined && (
        <ConvertDialog
          path={converting}
          onEnd={() => {
            setConverting(undefined);
            focusRow(converting);
          }}
          onReplaced={(to) => {
            focusNext.current = to;
          }}
        />
      )}
    </nav>
  );
};
