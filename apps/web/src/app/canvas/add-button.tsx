/** 「＋ 加入」 (Canvas in docs/design-system.md): what can be put on the canvas (白板) open, in the top bar. */
import type { CommandName } from "@kushi/core/core/keyboard/index.ts";
import { PlusIcon } from "../icons.tsx";
import { type CommandActions, runnable } from "../shell/commands.ts";
import { MenuButton } from "../shell/menu-button.tsx";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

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
      title={t(canvasMessages.addTo)}
      sheetLabel={t(canvasMessages.addTo)}
    >
      <PlusIcon />
      {t(canvasMessages.add)}
    </MenuButton>
  );
