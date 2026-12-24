import { settingsPath } from "@kushi/core/core/settings/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { unreadableText } from "../vault/unreadable-text.ts";
import type { SettingsOff } from "./vault-settings.ts";

/** Why the settings cannot be read or changed, in words; undefined while they are still being read. */
export const offReason = (off: SettingsOff): string | undefined =>
  match(off, {
    NotRead: () => undefined,
    ReadFailed: () => "沒辦法讀取設定。",
    NewerSettingsFile: () =>
      "這裡的設定是較新版本的 Kushi 存的，這個版本不能用，也不會改動它。更新 Kushi 之後就能用。",
    UnreadableSettingsFile: ({ problem }) => unreadableText("設定檔", settingsPath, problem),
  });
