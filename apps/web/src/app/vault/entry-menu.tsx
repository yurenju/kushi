import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { type MenuGroup, PointMenu } from "../shell/point-menu.tsx";
import { folderMessages } from "./folder.messages.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What a file tree menu acts on: a row's folder or file, or the root, from the blank space. */
export type MenuTarget =
  | { readonly kind: "folder"; readonly path: NotePath }
  | { readonly kind: "file"; readonly path: NotePath }
  | { readonly kind: "root" };

/** Where a menu opens: for what, and at which point of the viewport. */
export type MenuAt = {
  readonly target: MenuTarget;
  readonly x: number;
  readonly y: number;
};

/** The label of the menu, after what it acts on. */
const menuLabel = (target: MenuTarget | undefined): string =>
  t(
    target?.kind === "folder"
      ? entryMenuMessages.folder
      : target?.kind === "file"
        ? entryMenuMessages.file
        : folderMessages.tree,
  );

/** The menu of the file tree, of a row or of the blank space: focus goes back to the tree when it closes. */
export const EntryMenu = (props: {
  readonly at: MenuAt | undefined;
  readonly groups: readonly MenuGroup[];
  readonly onClose: (target: MenuTarget) => void;
}) => {
  const { at, onClose } = props;
  return (
    <PointMenu
      at={at}
      label={menuLabel(at?.target)}
      groups={props.groups}
      onClose={() => {
        if (at !== undefined) onClose(at.target);
      }}
    />
  );
};
