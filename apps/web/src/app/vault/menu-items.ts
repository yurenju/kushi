import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { platform } from "../../editor/view/index.ts";
import type { MenuGroup, MenuItem } from "../shell/point-menu.tsx";
import type { MenuTarget } from "./entry-menu.tsx";
import type { NewKeyPage } from "./remote-status.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the file tree does for the items of its menu, and what holds them back. */
export type MenuActions = {
  /** Makes a note in `folder` (the root when undefined) and opens it, to be named. */
  readonly newNote: (folder: NotePath | undefined) => void;
  /** Makes a canvas (白板) in `folder` (the root when undefined) and opens it; undefined on a phone, which only shows them. */
  readonly newCanvas: ((folder: NotePath | undefined) => void) | undefined;
  /** Starts naming a new folder in `folder` (the root when undefined). */
  readonly newFolder: (folder: NotePath | undefined) => void;
  readonly rename: (path: NotePath) => void;
  readonly move: (path: NotePath) => void;
  /** Asks before deleting the file or folder at `path`. */
  readonly deleteEntry: (path: NotePath) => void;
  /** Why renaming and moving are off now (`renamingOff`); undefined while they are not. */
  readonly renamingOff: string | undefined;
  /** Where the vault makes integration keys; absent when it makes none. */
  readonly newKey: NewKeyPage | undefined;
};

/**
 * The groups of the file tree's menu for `target`, in their fixed order
 * (Menu in docs/design-system.md):
 *
 * - a folder: 新增筆記、新增 Canvas、新增目錄 / 改名、搬移到… / 刪除
 * - a file: 改名、搬移到… / 刪除
 * - the blank space (the root): 新增筆記、新增 Canvas、新增目錄
 * - and last, on a Kushi server, a folder's or file's integration key.
 *
 * Each item says itself whether it is off: renaming and moving are when
 * `renamingOff` says why, as offline; creating and deleting are not (ADR 0011).
 */
export const menuGroups = (target: MenuTarget, actions: MenuActions): MenuGroup[] => {
  const { newCanvas } = actions;
  const creating: MenuItem[] = [];
  if (target.kind !== "file") {
    const folder = target.kind === "folder" ? target.path : undefined;
    creating.push(
      { label: t(entryMenuMessages.newNote), choose: () => actions.newNote(folder) },
      ...(newCanvas === undefined
        ? []
        : [{ label: t(entryMenuMessages.newCanvas), choose: () => newCanvas(folder) }]),
      { label: t(entryMenuMessages.newFolder), choose: () => actions.newFolder(folder) },
    );
  }
  if (target.kind === "root") return [creating];
  const { path } = target;
  const folder = target.kind === "folder";
  const editing: MenuItem[] = [
    {
      label: t(entryMenuMessages.rename),
      shortcut: "F2",
      off: actions.renamingOff,
      choose: () => actions.rename(path),
    },
    {
      label: t(entryMenuMessages.move),
      off: actions.renamingOff,
      choose: () => actions.move(path),
    },
  ];
  const { newKey } = actions;
  const deleting: MenuItem[] = [
    {
      label: t(entryMenuMessages.delete),
      shortcut: shortcutLabel("deleteEntry", platform()),
      danger: true,
      choose: () => actions.deleteEntry(path),
    },
  ];
  const integration: MenuItem[] =
    newKey === undefined
      ? []
      : [
          {
            label: t(folder ? entryMenuMessages.keyForFolder : entryMenuMessages.keyForFile),
            off: newKey.offline ? t(entryMenuMessages.newKeyOffline) : undefined,
            // The page opens in another tab: focus goes back to the row.
            refocus: true,
            choose: () => {
              window.open(newKey.address(path, folder), "_blank", "noopener,noreferrer");
            },
          },
        ];
  return [creating, editing, deleting, integration];
};
