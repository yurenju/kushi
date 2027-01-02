/**
 * The pages a pane (窗格) shows, each in a chunk of its own, but the ones
 * the shell has anyway. A route names its page as `component` too: nothing
 * draws that one, but the router loads it before the address is the current
 * one, so that a pane has its page at once.
 *
 * A page not loaded yet has React warn in development that a component
 * "called use() to suspend": expected, that is how `lazyRouteComponent` waits.
 * `React.lazy` would not, but it shows the fallback for a moment even for a
 * page loaded before.
 */
import { lazyRouteComponent } from "@tanstack/react-router";

export const NoteOrDay = lazyRouteComponent(() => import("../vault/note-or-day.tsx"), "NoteOrDay");
export const TaskPage = lazyRouteComponent(() => import("../tasks/task-page.tsx"), "TaskPage");
export const WeekPage = lazyRouteComponent(() => import("../tasks/week-page.tsx"), "WeekPage");
export const MonthPage = lazyRouteComponent(() => import("../tasks/month-page.tsx"), "MonthPage");
export const SettingsPage = lazyRouteComponent(
  () => import("../settings/settings-page.tsx"),
  "SettingsPage",
);
export const TrashPage = lazyRouteComponent(() => import("../trash/trash-page.tsx"), "TrashPage");
export const HistoryPage = lazyRouteComponent(
  () => import("../history/history-page.tsx"),
  "HistoryPage",
);
export const ActivityPage = lazyRouteComponent(
  () => import("../activity/activity-page.tsx"),
  "ActivityPage",
);
