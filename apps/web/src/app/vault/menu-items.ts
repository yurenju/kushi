import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { becomesWebp } from "@kushi/core/core/images/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { platform } from "../../editor/view/index.ts";
import {
  DeleteIcon,
  FileIcon,
  MoveIcon,
  NewFolderIcon,
  NewNoteIcon,
  RenameIcon,
} from "../menu-icons.tsx";
import type { MenuGroup, MenuItem } from "../shell/point-menu.tsx";
import { convertingMessages } from "./converting.messages.ts";
import type { MenuTarget } from "./entry-menu.tsx";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What the items of a file's or a folder's menu do, and what holds them back. */
export type EntryActions = {
  readonly rename: (path: NotePath) => void;
  /** Edits the title a note is listed by (筆記標題), with 改檔名… for its name; undefined for what is listed by that. */
  readonly editTitle?: ((path: NotePath) => void) | undefined;
  readonly move: (path: NotePath) => void;
  /** Asks before deleting the file or folder at `path`. */
  readonly deleteEntry: (path: NotePath) => void;
  /** Why renaming and moving are off now (`renamingOff`); undefined while they are not. */
  readonly renamingOff: string | undefined;
};

/** What the file tree does for the items of its menu, and what holds them back. */
export type MenuActions = EntryActions & {
  /** Asks before converting the image at a path to WebP (轉成 WebP); undefined where that is not offered. */
  readonly convert: ((path: NotePath) => void) | undefined;
  /** Makes a note in `folder` (the root when undefined) and opens it, to be named. */
  readonly newNote: (folder: NotePath | undefined) => void;
  /** Makes a canvas (白板) in `folder` (the root when undefined) and opens it; undefined on a phone, which only shows them. */
  readonly newCanvas: ((folder: NotePath | undefined) => void) | undefined;
  /** Starts naming a new folder in `folder` (the root when undefined). */
  readonly newFolder: (folder: NotePath | undefined) => void;
};

const namingItems = (path: NotePath, actions: EntryActions): MenuItem[] => {
  const { rename, editTitle, renamingOff: off } = actions;
  const shortcut = shortcutLabel("renameEntry", platform());
  const choose = () => rename(path);
  if (editTitle === undefined) {
    return [{ label: t(entryMenuMessages.rename), icon: RenameIcon, shortcut, off, choose }];
  }
  return [
    {
      label: t(entryMenuMessages.editTitle),
      icon: RenameIcon,
      shortcut,
      choose: () => editTitle(path),
    },
    { label: t(entryMenuMessages.renameFile), icon: FileIcon, off, choose },
  ];
};

/**
 * The groups that are the same for every file and folder, wherever its row
 * is, the file tree's or the note list's: 改名、搬移到… / 刪除. A note
 * listed by a title of its own has 修改標題、改檔名… in place of 改名.
 */
export const entryGroups = (path: NotePath, actions: EntryActions): MenuGroup[] => [
  [
    ...namingItems(path, actions),
    {
      label: t(entryMenuMessages.move),
      icon: MoveIcon,
      off: actions.renamingOff,
      choose: () => actions.move(path),
    },
  ],
  [
    {
      label: t(entryMenuMessages.delete),
      icon: DeleteIcon,
      shortcut: shortcutLabel("deleteEntry", platform()),
      danger: true,
      choose: () => actions.deleteEntry(path),
    },
  ],
];

/**
 * The groups of the file tree's menu for `target`, in their fixed order
 * (Menu in docs/design-system.md):
 *
 * - a folder: 新增筆記、新增 Canvas、新增目錄 / 改名、搬移到… / 刪除
 * - a file: 改名、搬移到… / 刪除, an image that can be with 轉成 WebP… before 刪除
 * - the blank space (the root): 新增筆記、新增 Canvas、新增目錄
 *
 * Each item says itself whether it is off: renaming, moving and converting are when
 * `renamingOff` says why, as offline; creating and deleting are not (ADR 0011).
 */
export const menuGroups = (target: MenuTarget, actions: MenuActions): MenuGroup[] => {
  const { newCanvas } = actions;
  const creating: MenuItem[] = [];
  if (target.kind !== "file") {
    const folder = target.kind === "folder" ? target.path : undefined;
    creating.push(
      {
        label: t(entryMenuMessages.newNote),
        icon: NewNoteIcon,
        choose: () => actions.newNote(folder),
      },
      ...(newCanvas === undefined
        ? []
        : [{ label: t(entryMenuMessages.newCanvas), choose: () => newCanvas(folder) }]),
      {
        label: t(entryMenuMessages.newFolder),
        icon: NewFolderIcon,
        choose: () => actions.newFolder(folder),
      },
    );
  }
  if (target.kind === "root") return [creating];
  const { path } = target;
  const [placing = [], ...others] = entryGroups(path, actions);
  const { convert } = actions;
  const converting: MenuItem[] =
    convert === undefined || target.kind !== "file" || !becomesWebp(path)
      ? []
      : [
          {
            label: t(convertingMessages.item),
            off: actions.renamingOff,
            choose: () => convert(path),
          },
        ];
  return [creating, placing, converting, ...others];
};
