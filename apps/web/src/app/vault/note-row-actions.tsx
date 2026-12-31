import { type MouseEvent, type ReactNode, useState } from "react";
import { taskOfMainNote } from "@kushi/core/core/tasks/index.ts";
import {
  childPath,
  folderOf,
  nameOf,
  type NotePath,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { menuPointFor, useMenuOnRelease } from "../shell/point-menu.tsx";
import { showClosableWarning, useNotices } from "../notice/notices.ts";
import { tasksOffReason } from "../tasks/tasks-off-notice.tsx";
import { useTaskStore } from "../tasks/task-store.ts";
import { DeleteFileDialog } from "./delete-file-dialog.tsx";
import { EntryMenu, type MenuAt } from "./entry-menu.tsx";
import { entryGroups } from "./menu-items.ts";
import { MoveEntryDialog } from "./move-dialog.tsx";
import { useMoveEntry } from "./moving.ts";
import { renamingOffInMenu, showRenamingOff, useWhyRenamingOff } from "./remote-status.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { changeNoteTitle } from "./changing-title.ts";
import { useNoteTitles, useTitlesNow } from "./note-titles.ts";
import { useSaving } from "./saving-context.ts";
import { savingMessages } from "./saving.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A note renamed in its row. */
export type RowRenaming = {
  readonly path: NotePath;
  /** Its own title (筆記標題), when that is edited; undefined for the name of its file, or for a main note (主筆記) its task's title. */
  readonly title: string | undefined;
};

/** How the rows of the note list take the focus once one is renamed, moved or deleted. */
export type RowFocus = {
  /** Now. */
  readonly focus: (path: NotePath) => void;
  /** The row of `to` once it is listed, or once `from` is gone without it, the one that was beside it. */
  readonly focusOnceListed: (from: NotePath, to: NotePath | undefined) => void;
  /** Not any more: nothing changed. */
  readonly cancel: () => void;
};

/**
 * What can be done with a note where it is listed, as in the file tree:
 * 改名 in its row, 搬移到… and 刪除, from its menu or by their shortcuts.
 * A main note (主筆記), listed by its task's title, has that renamed. One
 * with a title of its own has 修改標題, which F2 does, and 改檔名….
 */
export const useNoteRowActions = (
  rows: RowFocus,
): {
  readonly renaming: RowRenaming | undefined;
  readonly endRenaming: (name: string | undefined, refocus: boolean) => void;
  readonly startRenaming: (path: NotePath) => void;
  readonly startDeleting: (path: NotePath) => void;
  /** Opens the menu of the note at `path`, whose row is `row`; the browser's own comes on a phone. */
  readonly openMenu: (event: MouseEvent, row: Element, path: NotePath) => void;
  /** Whether the shortcuts and the menu work here: not on a phone. */
  readonly on: boolean;
  /** The menu and the dialogs, to be drawn beside the rows. */
  readonly overlays: ReactNode;
} => {
  const whyOff = useWhyRenamingOff();
  const listing = useVaultListing();
  const store = useTaskStore();
  const titles = useTitlesNow();
  const noteTitles = useNoteTitles();
  const vault = useVault();
  const { openNotes, clock } = useSaving();
  const notices = useNotices();
  const moveEntry = useMoveEntry();
  const onRelease = useMenuOnRelease();
  const on = !usePhoneLayout();
  const [menu, setMenu] = useState<(MenuAt & { readonly path: NotePath }) | undefined>(undefined);
  const [renaming, setRenaming] = useState<RowRenaming | undefined>(undefined);
  const [moving, setMoving] = useState<NotePath | undefined>(undefined);
  const [deleting, setDeleting] = useState<NotePath | undefined>(undefined);

  /** Says why the file at `path` cannot be renamed or moved now, if it cannot. */
  const isHeldBack = (path: NotePath): boolean => {
    const off = whyOff(path);
    if (off !== undefined) showRenamingOff(notices, off);
    return off !== undefined;
  };

  /** Says why the tasks, a main note's title with them, cannot be changed now, if they cannot. */
  const areTasksOff = (): boolean => {
    const { off } = store.getSnapshot();
    const reason = off === undefined ? undefined : tasksOffReason(off);
    if (reason !== undefined) showClosableWarning(notices, "tasks-off", reason);
    return off !== undefined;
  };

  const startNaming = (path: NotePath) => {
    setMenu(undefined);
    if (isHeldBack(path) || (titles.isMainNote(path) && areTasksOff())) return;
    setRenaming({ path, title: undefined });
  };

  const startTitling = (path: NotePath) => {
    setMenu(undefined);
    setRenaming({ path, title: titles.own(path) });
  };

  /** What F2 does: edits what the note is listed by. */
  const startRenaming = (path: NotePath) =>
    titles.own(path) === undefined ? startNaming(path) : startTitling(path);

  const changeTitle = async (path: NotePath, title: string) => {
    const services = { vault, openNotes, listing, clock, titles: noteTitles };
    const changed = await changeNoteTitle(services, path, title);
    if (changed._tag === "Ok") return;
    const name = noteTitles.now().of(path) ?? withoutNoteExtension(nameOf(path));
    showClosableWarning(notices, "title-not-changed", t(savingMessages.notSaved, { name }));
  };

  const endRenaming = (name: string | undefined, refocus: boolean) => {
    setRenaming(undefined);
    if (renaming === undefined) return;
    const { path: from, title } = renaming;
    if (title !== undefined) {
      if (refocus) rows.focusOnceListed(from, from);
      if (name !== undefined) void changeTitle(from, name);
      return;
    }
    const isMainNote = titles.isMainNote(from);
    const to = name === undefined || isMainNote ? from : childPath(folderOf(from), name);
    if (refocus) rows.focusOnceListed(from, to);
    if (name !== undefined && isMainNote) {
      const task = taskOfMainNote(store.getSnapshot().file, from, listing.mainNotes());
      if (task !== undefined && !store.change(task.id, { title: name })) areTasksOff();
    }
    if (to === from) return;
    void moveEntry(from, to).then((moved) => {
      if (moved || !refocus) return;
      rows.cancel();
      rows.focus(from);
    });
  };

  const startMoving = (path: NotePath) => {
    setMenu(undefined);
    if (!isHeldBack(path)) setMoving(path);
  };

  const startDeleting = (path: NotePath) => {
    setMenu(undefined);
    setDeleting(path);
  };

  return {
    renaming,
    endRenaming,
    startRenaming,
    startDeleting,
    on,
    openMenu: (event, row, path) => {
      if (!on) return;
      event.preventDefault();
      const at = { target: { kind: "file", path }, path, ...menuPointFor(event, row) } as const;
      onRelease(event.buttons, () => setMenu(at));
    },
    overlays: (
      <>
        <EntryMenu
          at={menu}
          groups={
            menu === undefined
              ? []
              : entryGroups(menu.path, {
                  rename: startNaming,
                  editTitle: titles.own(menu.path) === undefined ? undefined : startTitling,
                  move: startMoving,
                  deleteEntry: startDeleting,
                  renamingOff: renamingOffInMenu(whyOff(menu.path)),
                })
          }
          onClose={() => {
            setMenu(undefined);
            if (menu !== undefined) rows.focus(menu.path);
          }}
        />
        <MoveEntryDialog
          moving={moving}
          onEnd={() => setMoving(undefined)}
          onMoved={rows.focusOnceListed}
          onNotMoved={rows.focus}
          onClose={rows.focus}
        />
        {deleting !== undefined && (
          <DeleteFileDialog
            path={deleting}
            onEnd={() => {
              setDeleting(undefined);
              rows.focus(deleting);
            }}
            onGone={() => rows.focusOnceListed(deleting, undefined)}
          />
        )}
      </>
    ),
  };
};
