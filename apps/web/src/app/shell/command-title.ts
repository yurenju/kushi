import type { CommandName } from "@kushi/core/core/keyboard/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commandMenuMessages } from "./command-menu.messages.ts";
import { commandMessages } from "./commands.messages.ts";

const TITLES: Readonly<Record<CommandName, Message>> = commandMessages;
const MENU_TITLES: Readonly<Partial<Record<CommandName, Message>>> = commandMenuMessages;

/** What the command palette calls a command, which it is found by. */
export const commandTitle = (command: CommandName): string => t(TITLES[command]);

/** What a menu or a button calls a command: its title, unless it has another there. */
export const commandMenuTitle = (command: CommandName): string =>
  t(MENU_TITLES[command] ?? TITLES[command]);
