/**
 * The pages of the phone layout (手機版面, MobileShell in
 * docs/design-system.md), by what the buttons at the bottom have for them.
 */
export type PhonePage =
  | "list"
  | "folder"
  | "tasks"
  | "week"
  | "month"
  /** A note that is none of those below. */
  | "note"
  /** The main note (主筆記) of a task. */
  | "mainNote"
  /** A daily note (每日筆記), or a day with none yet. */
  | "day"
  /** One task (任務內頁). */
  | "task"
  | "canvas"
  /** The settings, the activity log, and an address with nothing there. */
  | "other";
