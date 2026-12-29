import type { ReactNode } from "react";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "../days/days.messages.ts";
import { fileOf, useOpening, usePaneItem } from "../panes/panes.tsx";
import { useOpenDay } from "./day-link.tsx";
import { useDailyNoteDay } from "./use-daily-note-day.ts";

/** A way to look at the days: one, with its daily note (每日筆記), or 一週. */
type DayView = "day" | "week";

const VIEWS: readonly { readonly view: DayView; readonly name: Message }[] = [
  { view: "day", name: daysMessages.dayView },
  { view: "week", name: daysMessages.weekView },
];

/** How `item` looks at the days, and the day the other ways go to from it; undefined for what is of no day. */
const viewOf = (
  item: PaneItem,
  /** The day the note it is, if it is one, is the daily note of. */
  dailyOf: Day | undefined,
): { readonly view: DayView; readonly day: Day } | undefined => {
  if (item.kind === "week" || item.kind === "day") {
    return isDay(item.day) ? { view: item.kind, day: item.day } : undefined;
  }
  return dailyOf === undefined ? undefined : { view: "day", day: dailyOf };
};

/**
 * 日｜週 of the pane this is in (切換鈕 in docs/design-system.md), while it
 * shows one of them: goes to another, at the same days.
 */
export const DayViews = (): ReactNode => {
  const item = usePaneItem();
  const opening = useOpening();
  const openDay = useOpenDay();
  const shown = viewOf(item, useDailyNoteDay(fileOf(item)));
  if (shown === undefined) return null;
  const { day } = shown;
  const go = (view: DayView) => {
    if (view === shown.view) return;
    if (view === "day") openDay(day);
    else opening.open({ kind: view, day });
  };
  return (
    <div className="joined-buttons day-views" role="group" aria-label={t(daysMessages.views)}>
      {VIEWS.map(({ view, name }) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === shown.view}
          onClick={() => go(view)}
        >
          {t(name)}
        </button>
      ))}
    </div>
  );
};
