import { useRouteContext } from "@tanstack/react-router";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { nameOf, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import type { ContentHash, HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type { ServerHistory } from "@kushi/core/sync/server-history.ts";
import type {
  ChangeHistory,
  HistoryTrouble,
} from "@kushi/core/workflows/change-history/change-history.ts";
import {
  restoreVersion,
  type Restoring,
} from "@kushi/core/workflows/change-history/restore-version.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { closing, type NoticeAction, useNotices } from "../notice/notices.ts";
import { historyAt } from "../panes/history-item.ts";
import { useOpening } from "../panes/panes.tsx";
import { useComingBack } from "../vault/coming-back.ts";
import { useNoteTitles } from "../vault/note-titles.ts";
import { useSaving } from "../vault/saving-context.ts";
import { momentOfVersion } from "./history-text.ts";
import { historyMessages } from "./history.messages.ts";

/** One notice at a time: the last restoring is what it is about. */
const NOTICE = "version-restored";

const NOT_RESTORED = {
  offline: historyMessages.notRestoredOffline,
  failed: historyMessages.notRestoredFailed,
  gone: historyMessages.notRestoredGone,
} as const satisfies Record<HistoryTrouble, unknown>;

const NOT_UNDONE = {
  offline: historyMessages.notUndoneOffline,
  failed: historyMessages.notUndoneFailed,
  gone: historyMessages.notUndoneGone,
} as const satisfies Record<HistoryTrouble, unknown>;

/**
 * Restores the note at `path` to `version` (還原), if it is still the
 * `newest` the person saw; what was typed here just before counts as that. What is
 * open of it then shows it, and a notice says what came of it, with 復原,
 * which outlives the page. Resolves to whether it was restored.
 */
export const useRestoreVersion = (
  server: ServerHistory,
  history: ChangeHistory,
  path: NotePath,
): ((version: HistoryVersion, newest: HistoryVersion) => Promise<boolean>) => {
  const { clock } = useRouteContext({ from: "__root__" });
  const notices = useNotices();
  const opening = useOpening();
  const comingBack = useComingBack();
  const titles = useNoteTitles();
  const { autosaves, openNotes } = useSaving();

  const name = () => titles.now().of(path) ?? withoutNoteExtension(nameOf(path));
  const say = (
    tone: "info" | "warn",
    text: string,
    actions: readonly NoticeAction[],
    stays = false,
  ) => notices.show({ key: NOTICE, tone, text, actions, stays });
  const close = () => closing(notices, NOTICE);

  const restore = async (id: string, now: ContentHash): Promise<Restoring> => {
    const restoring = await restoreVersion(server, path, id, now);
    if (restoring._tag === "Restored") await comingBack.runAfresh();
    return restoring;
  };

  /** Back to the version `id`, which the note was before it was restored to `restored`. */
  const undo = async (id: string, restored: ContentHash): Promise<void> => {
    say("info", t(historyMessages.undoing, { name: name() }), [], true);
    // What was typed since is not to be replaced.
    await autosaves.flush();
    const undone = await restore(id, restored);
    switch (undone._tag) {
      case "Restored":
        say("info", t(historyMessages.undone, { name: name() }), [close()]);
        return;
      case "Changed":
        say("warn", t(historyMessages.notUndoneChanged, { name: name() }), [
          {
            label: t(historyMessages.openHistory),
            run: () => {
              notices.dismiss(NOTICE);
              opening.open(historyAt(path));
            },
          },
          close(),
        ]);
        return;
      case "NotRestored":
        say("warn", t(NOT_UNDONE[undone.trouble], { name: name() }), [
          ...(undone.trouble === "gone"
            ? []
            : [{ label: t(commonMessages.tryAgain), run: () => void undo(id, restored) }]),
          close(),
        ]);
    }
  };

  return async (version, newest) => {
    let before = newest;
    if (openNotes.fileAt(path)?.pending() === true || openNotes.hasUnwritten(path)) {
      await autosaves.flush();
      await history.refresh();
      before = history.state().versions?.[0] ?? newest;
    }
    const restored = await restore(version.id, before.hash);
    if (restored._tag === "Restored") {
      const undoing = {
        label: t(historyMessages.undo),
        run: () => void undo(before.id, restored.hash),
      };
      const moment = momentOfVersion(version, localDay(clock.now()));
      say("info", t(historyMessages.restored, { name: name(), moment }), [undoing, close()]);
      return true;
    }
    if (restored._tag === "Changed" || restored.trouble === "gone") await history.refresh();
    const why =
      restored._tag === "Changed"
        ? historyMessages.notRestoredChanged
        : NOT_RESTORED[restored.trouble];
    say("warn", t(why, { name: name() }), [close()]);
    return false;
  };
};
