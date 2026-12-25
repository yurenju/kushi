import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { type MenuGroup, PointMenu } from "../shell/point-menu.tsx";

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
  target?.kind === "folder" ? "目錄" : target?.kind === "file" ? "檔案" : "目錄樹";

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
