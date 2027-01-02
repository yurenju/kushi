/** How the change history (修改紀錄) writes a writing session: when, by whom, and how much changed. */
import { type Difference, differs } from "@kushi/core/core/differences/index.ts";
import { type Day, localDay } from "@kushi/core/core/tasks/index.ts";
import type { HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type { WritingSession } from "@kushi/core/workflows/change-history/writing-sessions.ts";
import { t } from "../../lib/i18n/index.ts";
import { actorLabel } from "../activity/activity-view.ts";
import { longDate, timeOfDay } from "../days/day-text.ts";
import { historyMessages } from "./history.messages.ts";

/** When `session` was written, without the day: 「14:18–15:13」, or 「15:13」 for one version. */
export const timesOf = ({ oldest, newest }: WritingSession): string => {
  const from = timeOfDay(new Date(oldest.savedAt));
  const to = timeOfDay(new Date(newest.savedAt));
  return from === to ? to : t(historyMessages.range, { from, to });
};

/** When `version` was saved: 「1 月 1 日 15:13」. */
export const momentOfVersion = ({ savedAt }: HistoryVersion, today: Day): string =>
  t(historyMessages.moment, {
    date: longDate(localDay(new Date(savedAt)), today),
    time: timeOfDay(new Date(savedAt)),
  });

/** The same with the day: 「1 月 1 日 14:18–15:13」, and with both where it went past midnight. */
export const momentOf = (session: WritingSession, today: Day): string => {
  const { oldest, newest } = session;
  const isOneDay = localDay(new Date(oldest.savedAt)) === localDay(new Date(newest.savedAt));
  if (!isOneDay) {
    return t(historyMessages.range, {
      from: momentOfVersion(oldest, today),
      to: momentOfVersion(newest, today),
    });
  }
  return t(historyMessages.moment, {
    date: longDate(localDay(new Date(session.newest.savedAt)), today),
    time: timesOf(session),
  });
};

/** Who wrote `session`, named as the activity log (活動紀錄) names them. */
export const authorOf = ({ newest }: WritingSession): string =>
  newest.actor === undefined ? t(historyMessages.unknownActor) : actorLabel(newest.actor);

/** How much changed: 「加了 12 字，刪了 3 字」. */
export const changeText = (difference: Difference): string => {
  const { added, deleted } = difference;
  const came = t(historyMessages.added, { count: added });
  const went = t(historyMessages.deleted, { count: deleted });
  if (added > 0 && deleted > 0) {
    return t(historyMessages.addedAndDeleted, { added: came, deleted: went });
  }
  if (added > 0) return came;
  if (deleted > 0) return went;
  return t(differs(difference) ? historyMessages.onlySpace : historyMessages.noDifference);
};
