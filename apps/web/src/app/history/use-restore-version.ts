import { useRouteContext } from "@tanstack/react-router";
import { localDay } from "@kushi/core/core/tasks/index.ts";
import { nameOf, type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import type { ContentHash, HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type { ServerHistory } from "@kushi/core/sync/server-history.ts";
import type { ChangeHistory } from "@kushi/core/workflows/change-history/change-history.ts";
import {
  restoreVersion,
  type Restoring,
  type RestoreTrouble,
} from "@kushi/core/workflows/change-history/restore-version.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { closing, type NoticeAction, useNotices } from "../notice/notices.ts";
import { historyAt } from "../panes/history-item.ts";
import { useOpening } from "../panes/panes.tsx";
import { useComingBack } from "../vault/coming-back.ts";
import { useMoves } from "../vault/moves.ts";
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
  unsent: historyMessages.notRestoredUnsent,
} as const satisfies Record<RestoreTrouble, unknown>;

const NOT_UNDONE = {
  offline: historyMessages.notUndoneOffline,
  failed: historyMessages.notUndoneFailed,
  gone: historyMessages.notUndoneGone,
  unsent: historyMessages.notUndoneUnsent,
} as const satisfies Record<RestoreTrouble, unknown>;

/** Restoring the note at a path (還原), in two steps with the question between them. */
export type RestoreVersion = {
  /**
   * What restoring would replace: the newest version, with what was typed
   * here and not saved yet in it. Undefined when that is not `seen`, the
   * newest the person saw, with nothing more than that: a notice says so.
   */
  readonly begin: (seen: HistoryVersion) => Promise<HistoryVersion | undefined>;
  /**
   * Makes `version` the note's content, if that is still what `replaced`
   * has. What is open of it then shows it, and a notice says what came of
   * it, with 復原, which outlives the page. Resolves to whether it did.
   */
  readonly restore: (version: HistoryVersion, replaced: HistoryVersion) => Promise<boolean>;
};

export const useRestoreVersion = (
  server: ServerHistory,
  history: ChangeHistory,
  path: NotePath,
): RestoreVersion => {
  const { clock } = useRouteContext({ from: "__root__" });
  const notices = useNotices();
  const opening = useOpening();
  const comingBack = useComingBack();
  const moves = useMoves();
  const titles = useNoteTitles();
  const { autosaves, openNotes } = useSaving();

  const nameAt = (at: NotePath) => titles.now().of(at) ?? withoutNoteExtension(nameOf(at));
  const say = (
    tone: "info" | "warn",
    text: string,
    actions: readonly NoticeAction[],
    stays = false,
  ) => notices.show({ key: NOTICE, tone, text, actions, stays });
  const close = () => closing(notices, NOTICE);

  const hasUnsaved = (at: NotePath) =>
    openNotes.fileAt(at)?.pending() === true || openNotes.hasUnwritten(at);

  const restoreAt = async (at: NotePath, id: string, now: ContentHash): Promise<Restoring> => {
    // What was typed is not to be replaced unsaved.
    await autosaves.flush();
    if (hasUnsaved(at)) return { _tag: "NotRestored", trouble: "unsent" };
    const restoring = await restoreVersion(server, at, id, now);
    if (restoring._tag === "Restored") await comingBack.runAfresh();
    return restoring;
  };

  /** Back to the version `id`, which the note, wherever it is by now, was before it was restored to `restored`. */
  const undo = async (
    whereNow: () => NotePath,
    id: string,
    restored: ContentHash,
  ): Promise<void> => {
    const at = whereNow();
    const name = nameAt(at);
    say("info", t(historyMessages.undoing, { name }), [], true);
    const undone = await restoreAt(at, id, restored);
    switch (undone._tag) {
      case "Restored":
        say("info", t(historyMessages.undone, { name }), [close()]);
        return;
      case "Changed":
        say("warn", t(historyMessages.notUndoneChanged, { name }), [
          {
            label: t(historyMessages.openHistory),
            run: () => {
              notices.dismiss(NOTICE);
              opening.open(historyAt(whereNow()));
            },
          },
          close(),
        ]);
        return;
      case "NotRestored":
        say("warn", t(NOT_UNDONE[undone.trouble], { name }), [
          ...(undone.trouble === "gone"
            ? []
            : [
                { label: t(commonMessages.tryAgain), run: () => void undo(whereNow, id, restored) },
              ]),
          close(),
        ]);
    }
  };

  const sayChanged = () =>
    say("warn", t(historyMessages.notRestoredChanged, { name: nameAt(path) }), [close()]);

  return {
    begin: async (seen) => {
      if (!hasUnsaved(path)) return seen;
      // First without it: what another device wrote would be taken for what was typed here.
      await history.refresh();
      const newest = history.state().versions?.[0];
      if (newest !== undefined && newest.hash !== seen.hash) {
        sayChanged();
        return undefined;
      }
      await autosaves.flush();
      await history.refresh();
      return history.state().versions?.[0];
    },
    restore: async (version, replaced) => {
      const restored = await restoreAt(path, version.id, replaced.hash);
      const name = nameAt(path);
      if (restored._tag === "Restored") {
        const whereNow = moves.follow(path);
        const moment = momentOfVersion(version, localDay(clock.now()));
        say("info", t(historyMessages.restored, { name, moment }), [
          {
            label: t(historyMessages.undo),
            run: () => void undo(whereNow, replaced.id, restored.hash),
          },
          close(),
        ]);
        return true;
      }
      if (restored._tag === "Changed" || restored.trouble === "gone") await history.refresh();
      if (restored._tag === "Changed") sayChanged();
      else say("warn", t(NOT_RESTORED[restored.trouble], { name }), [close()]);
      return false;
    },
  };
};
