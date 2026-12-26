import { type CommandName, shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";

/** The tooltip of a button that does as `command`, called `label` there: that, and the command's keys. */
export const withShortcut = (label: string, command: CommandName): string =>
  t(commonMessages.withShortcut, { label, shortcut: shortcutLabel(command, platform()) });
