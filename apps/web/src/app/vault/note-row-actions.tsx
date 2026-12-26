import { type MouseEvent, type ReactNode, useState } from "react";
import { taskOfMainNote } from "@kushi/core/core/tasks/index.ts";
import { childPath, folderOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { menuPointFor, useMenuOnRelease } from "../shell/point-menu.tsx";
import { showClosableWarning, useNotices } from "../notice/notices.ts";
import { useTitlesNow } from "../tasks/main-note-titles.ts";
import { tasksOffReason } from "../tasks/tasks-off-notice.tsx";
import { useTaskStore } from "../tasks/task-store.ts";
import { DeleteFileDialog } from "./delete-file-dialog.tsx";
import { EntryMenu, type MenuAt } from "./entry-menu.tsx";
import { entryGroups } from "./menu-items.ts";
import { MoveEntryDialog } from "./move-dialog.tsx";
import { useMoveEntry } from "./moving.ts";
import { renamingOff, showRenamingOff, useRemoteStatus, whyRenamingOff } from "./remote-status.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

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
 * A main note (主筆記), listed by its task's title, has that renamed.
 */
export const useNoteRowActions = (
  rows: RowFocus,
): {
  readonly renaming: NotePath | undefined;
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
  const vault = useVault();
  const remoteView = useRemoteStatus(vault);
  const listing = useVaultListing();
  const store = useTaskStore();
  const titles = useTitlesNow();
  const notices = useNotices();
  const moveEntry = useMoveEntry();
  const onRelease = useMenuOnRelease();
  const on = !usePhoneLayout();
  const [menu, setMenu] = useState<(MenuAt & { readonly path: NotePath }) | undefined>(undefined);
  const [renaming, setRenaming] = useState<NotePath | undefined>(undefined);
  const [moving, setMoving] = useState<NotePath | undefined>(undefined);
  const [deleting, setDeleting] = useState<NotePath | undefined>(undefined);

  /** Says why the file at `path` cannot be renamed or moved now, if it cannot. */
  const isHeldBack = (path: NotePath): boolean => {
    const off = whyRenamingOff(remoteView, path);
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

  const startRenaming = (path: NotePath) => {
    setMenu(undefined);
    if (isHeldBack(path) || (titles.has(path) && areTasksOff())) return;
    setRenaming(path);
  };

  const endRenaming = (name: string | undefined, refocus: boolean) => {
    const from = renaming;
    setRenaming(undefined);
    if (from === undefined) return;
    const isMainNote = titles.has(from);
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
                  rename: startRenaming,
                  move: startMoving,
                  deleteEntry: startDeleting,
                  renamingOff: renamingOff(remoteView, menu.path),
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
