/**
 * The pages a pane (窗格) shows, each in a chunk of its own, but the ones
 * the shell has anyway. A route names its page as `component` too: nothing
 * draws that one, but the router loads it before the address is the current
 * one, so that a pane has its page at once.
 */
import { lazyRouteComponent } from "@tanstack/react-router";

export const NoteOrDay = lazyRouteComponent(() => import("../vault/note-or-day.tsx"), "NoteOrDay");
export const TaskPage = lazyRouteComponent(() => import("../tasks/task-page.tsx"), "TaskPage");
export const SettingsPage = lazyRouteComponent(
  () => import("../settings/settings-page.tsx"),
  "SettingsPage",
);
export const ActivityPage = lazyRouteComponent(
  () => import("../activity/activity-page.tsx"),
  "ActivityPage",
);
