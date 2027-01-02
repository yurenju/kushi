import { type PaneItem } from "@kushi/core/core/panes/index.ts";
import { nameOf, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { settingsMessages } from "../settings/settings.messages.ts";
import { breadcrumbMessages } from "../shell/breadcrumb.messages.ts";
import { useTitlesNow } from "../vault/note-titles.ts";
import { useShownPath } from "../vault/moves.ts";
import { useVault } from "../vault/vault-context.ts";
import { fileOf } from "./panes.tsx";

/** What a pane that shows a thing is called: by a note's title (筆記標題) or name, or as its top bar says it. */
export const usePaneNames = (): ((item: PaneItem) => string) => {
  const titles = useTitlesNow();
  const vault = useVault();
  const shownPath = useShownPath();
  return (item) => {
    switch (item.kind) {
      case "file": {
        const path = fileOf(item);
        if (path === undefined) return vault.name;
        return titles.of(path) ?? withoutNoteExtension(nameOf(shownPath(path)));
      }
      case "day":
        return item.day;
      case "week":
        return t(breadcrumbMessages.week);
      case "month":
        return t(breadcrumbMessages.month);
      case "tasks":
        return t(breadcrumbMessages.tasks);
      case "settings":
        return t(settingsMessages.title);
      case "history":
        return t(breadcrumbMessages.history);
      case "activity":
        return t(breadcrumbMessages.activity);
      case "trash":
        return t(breadcrumbMessages.trash);
      case "folder":
      case "start":
      case "notFound":
        return vault.name;
      default:
        return unreachable(item);
    }
  };
};
