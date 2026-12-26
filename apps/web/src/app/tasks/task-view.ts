import { readSetting, writeSetting } from "../storage/local-settings.ts";

/** A way the task page (任務頁) shows the tasks: 清單, in groups by day, or 一週, a week of days. */
export type TaskView = "list" | "week";

const STORAGE_KEY = "kushi-task-view";

const isTaskView = (value: string | undefined): value is TaskView =>
  value === "list" || value === "week";

/** `value`, of an address or a layout, as a way to show the tasks; undefined for anything else. */
export const taskViewOf = (value: string | undefined): TaskView | undefined =>
  isTaskView(value) ? value : undefined;

/** The one last chosen on this device, which the task page opens in. */
export const lastTaskView = (): TaskView => taskViewOf(readSetting(STORAGE_KEY)) ?? "list";

export const rememberTaskView = (view: TaskView): void => writeSetting(STORAGE_KEY, view);
