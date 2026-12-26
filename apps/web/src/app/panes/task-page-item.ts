/** What the task page (任務頁) is shown with, in its address and in the pane it is in. */
import type { PaneItem } from "@kushi/core/core/panes/index.ts";

export type TaskSearch = {
  /** The ID of a task to open with the page. */
  readonly open?: string | undefined;
  /** How it shows the tasks (`TaskView`); absent, as it did last on this device. */
  readonly view?: string | undefined;
};

/** What of `raw`, the search of an address or the params of a pane, is the task page's. */
export const taskSearchOf = (raw: Readonly<Record<string, unknown>>): TaskSearch => {
  const { open, view } = raw;
  return {
    ...(typeof open === "string" ? { open } : {}),
    ...(typeof view === "string" ? { view } : {}),
  };
};

/** The task page, shown with `search`. */
export const taskPageWith = (search: TaskSearch): PaneItem => {
  const params = Object.fromEntries(
    Object.entries(search).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return Object.keys(params).length === 0 ? { kind: "tasks" } : { kind: "tasks", params };
};
