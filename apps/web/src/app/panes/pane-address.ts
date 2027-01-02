/**
 * The address and what it names (ADR 0004): the one place that reads one for
 * what is in the main area. Everything else asks the panes (panes.tsx).
 */
import { linkOptions, type RegisteredRouter } from "@tanstack/react-router";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { historyAt, historySearchOf } from "./history-item.ts";
import { monthSearchOf } from "./month-item.ts";
import { trashedShownIn, trashPageAt } from "./trash-item.ts";
import { taskPageWith, taskSearchOf } from "./task-page-item.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";

/**
 * What the address names, by the routes it matches: the pane in use shows
 * it. The task page's as it was with 一週 is the week of `today` (ADR 0004):
 * what `addressOf` gives for that takes its place (panes-store.ts).
 */
export const itemAt = (
  matches: RegisteredRouter["state"]["matches"],
  today: () => Day,
): PaneItem => {
  const match = matches.at(-1);
  switch (match?.routeId) {
    case "/":
      return { kind: "start" };
    case "/n/$": {
      const { _splat: path = "" } = match.params;
      return { kind: "file", path };
    }
    case "/f/$": {
      const { _splat: path = "" } = match.params;
      return { kind: "folder", path };
    }
    case "/history/$": {
      const { _splat: path = "" } = match.params;
      return historyAt(path, match.search);
    }
    case "/day/$day":
      return { kind: "day", day: match.params.day };
    case "/week/$day":
      return { kind: "week", day: match.params.day };
    case "/month/$month": {
      const { day } = match.search;
      return {
        kind: "month",
        month: match.params.month,
        ...(day === undefined ? {} : { params: { day } }),
      };
    }
    case "/tasks": {
      const { open, view, ...search } = match.search;
      if (view === "week") return { kind: "week", day: today() };
      return taskPageWith(open === undefined ? search : { open });
    }
    case "/tasks_/$task":
      return taskPageWith({ open: match.params.task });
    case "/settings":
      return { kind: "settings" };
    case "/activity":
      return { kind: "activity" };
    case "/trash":
      return trashPageAt(undefined);
    case "/trash_/$id":
      return trashPageAt(match.params.id);
    case "__root__":
    case undefined:
      return { kind: "notFound" };
    default:
      return unreachable(match);
  }
};

/** Whether the address is one of an earlier version, for what has another now. */
export const isOldAddress = (matches: RegisteredRouter["state"]["matches"]): boolean => {
  const match = matches.at(-1);
  return match?.routeId === "/tasks" && match.search.view === "week";
};

/** The address of `item`, which `itemAt` reads as it. */
export const addressOf = (item: PaneItem) => {
  switch (item.kind) {
    case "file":
      return linkOptions({ to: "/n/$", params: { _splat: item.path } });
    case "folder":
      return linkOptions({ to: "/f/$", params: { _splat: item.path } });
    case "history":
      return linkOptions({
        to: "/history/$",
        params: { _splat: item.path },
        search: historySearchOf(item.params ?? {}),
      });
    case "day":
      return linkOptions({ to: "/day/$day", params: { day: item.day } });
    case "week":
      return linkOptions({ to: "/week/$day", params: { day: item.day } });
    case "month":
      return linkOptions({
        to: "/month/$month",
        params: { month: item.month },
        search: monthSearchOf(item.params ?? {}),
      });
    case "tasks": {
      const { open, ...search } = taskSearchOf(item.params ?? {});
      return open === undefined
        ? linkOptions({ to: "/tasks", search })
        : linkOptions({ to: "/tasks/$task", params: { task: open } });
    }
    case "settings":
      return linkOptions({ to: "/settings" });
    case "activity":
      return linkOptions({ to: "/activity" });
    case "trash": {
      const id = trashedShownIn(item);
      return id === undefined
        ? linkOptions({ to: "/trash" })
        : linkOptions({ to: "/trash/$id", params: { id } });
    }
    case "start":
    case "notFound":
      return linkOptions({ to: "/" });
    default:
      return unreachable(item);
  }
};
