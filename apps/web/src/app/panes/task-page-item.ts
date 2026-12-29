/** What the task page (任務頁) is shown with, in its address and in the pane it is in. */
import type { PaneItem } from "@kushi/core/core/panes/index.ts";
import { type Tag, tagOf } from "@kushi/core/core/tasks/index.ts";

export type TaskSearch = {
  /** The ID of the task to show: on a page of its own in the phone layout (任務內頁), open in the list on a computer. */
  readonly open?: string | undefined;
  /** The one tag (標籤) whose tasks its list shows, without its `#`; absent, all of them. */
  readonly tag?: Tag | undefined;
};

/** What of `raw`, the search of an address or the params of a pane, is the task page's. */
export const taskSearchOf = (raw: Readonly<Record<string, unknown>>): TaskSearch => {
  const { open, tag } = raw;
  const shown = typeof tag === "string" ? tagOf(tag) : undefined;
  return {
    ...(typeof open === "string" ? { open } : {}),
    ...(shown === undefined ? {} : { tag: shown }),
  };
};

/**
 * The search of the address of the task page. Until 2026-12 it showed 一週
 * too, at `?view=week`: an address kept since still has that (pane-address.ts).
 */
export const taskRouteSearchOf = (
  raw: Readonly<Record<string, unknown>>,
): TaskSearch & { readonly view?: "week" } => ({
  ...taskSearchOf(raw),
  ...(raw["view"] === "week" ? { view: "week" } : {}),
});

/** The task page, shown with `search`. */
export const taskPageWith = (search: TaskSearch): PaneItem => {
  const params = Object.fromEntries(
    Object.entries(search).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return Object.keys(params).length === 0 ? { kind: "tasks" } : { kind: "tasks", params };
};

/** The list of the task page, of the tasks with `tag` alone. */
export const taggedTasksAt = (tag: Tag): PaneItem => taskPageWith({ tag });
