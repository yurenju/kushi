import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { unreadableText } from "../vault/unreadable-text.ts";
import { settingsMessages } from "./settings.messages.ts";
import type { SettingsOff } from "./vault-settings.ts";

/** Why the settings cannot be read or changed, in words; undefined while they are still being read. */
export const offReason = (off: SettingsOff): string | undefined =>
  match(off, {
    NotRead: () => undefined,
    ReadFailed: () => t(settingsMessages.readFailed),
    NewerSettingsFile: () => t(settingsMessages.newer),
    UnreadableSettingsFile: ({ problem }) => unreadableText("settings", settingsPath, problem),
  });
