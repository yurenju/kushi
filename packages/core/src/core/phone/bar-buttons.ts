import type { PhonePage } from "./phone-page.ts";

/** A button at the bottom of the phone layout (底部按鈕). */
export type BarButton =
  | "today"
  | "tasks"
  | "outline"
  | "findCard"
  | "search"
  | "newNote"
  | "newTask"
  | "edit"
  | "more";

const BUTTONS: Readonly<Record<PhonePage, readonly BarButton[]>> = {
  list: ["today", "tasks", "search", "newNote", "more"],
  folder: ["today", "tasks", "search", "newNote", "more"],
  tasks: ["today", "tasks", "search", "newTask", "more"],
  week: ["today", "tasks", "search", "newTask", "more"],
  month: ["today", "tasks", "search", "newTask", "more"],
  note: ["today", "outline", "search", "more"],
  mainNote: ["today", "outline", "search", "more"],
  day: ["today", "tasks", "search", "more"],
  task: ["today", "tasks", "search", "more"],
  canvas: ["today", "findCard", "search", "more"],
  other: ["today", "tasks", "search", "more"],
};

/** The pages with a text, which opens to be read (閱讀). */
const WITH_TEXT: readonly PhonePage[] = ["note", "mainNote", "day", "task"];

/**
 * The buttons of `page`, from the left. 搜尋 and 更多 are on every page, in
 * that order. 編輯 is there only where a text `reads` first, for a finger:
 * in a narrow window on a computer a click writes.
 */
export const barButtons = (page: PhonePage, reads: boolean): readonly BarButton[] => {
  const buttons = BUTTONS[page];
  if (!reads || !WITH_TEXT.includes(page)) return buttons;
  return buttons.flatMap((button) => (button === "more" ? (["edit", "more"] as const) : [button]));
};
