/** 「＋ 加入」 (Canvas in docs/design-system.md): what can be put on the canvas (白板) open, in the top bar. */
import type { CommandName } from "@kushi/core/core/keyboard/index.ts";
import { PlusIcon } from "../icons.tsx";
import { type CommandActions, runnable } from "../shell/commands.ts";
import { MenuButton } from "../shell/menu-button.tsx";

/** The commands that put something on the canvas, in the order they are offered; the menu on empty canvas has the same. */
export const ADDING_COMMANDS = [
  "addNote",
  "addTextCard",
  "addGroup",
] as const satisfies readonly CommandName[];

/** There where any of them can be done now. */
export const AddButton = ({ actions }: { readonly actions: CommandActions }) =>
  ADDING_COMMANDS.some((command) => runnable(actions, command) !== undefined) && (
    <MenuButton
      commands={[ADDING_COMMANDS]}
      actions={actions}
      className="top-bar-button canvas-add-button"
      title="加入到白板"
      sheetLabel="加入到白板"
    >
      <PlusIcon />
      加入
    </MenuButton>
  );
