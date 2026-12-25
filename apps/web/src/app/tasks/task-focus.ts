import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";
import { taskCheckId } from "./task-check.tsx";

/**
 * What tells the row of the task `id` from others on the page: a subtask on
 * a day has one in its day's group, and one under its parent, `within` the
 * row of the task that was opened.
 */
export const rowIdOf = (id: string, within: string | undefined): string =>
  within === undefined ? id : `${within}--${id}`;

/** The box of the row after the row `rowId` on the page, or of the one before: what takes the focus once it is gone. */
export const boxBeside = (rowId: string): Element | undefined => {
  const boxes = Array.from(document.querySelectorAll(".task-check"));
  const at = boxes.findIndex((box) => box.id === taskCheckId(rowId));
  return boxes[at + 1] ?? boxes[at - 1];
};

/** Puts the focus on `target`, or on the heading of the tasks when that is gone, if what had it is gone. */
export const focusOnTasks = (target: Element | null | undefined): void => {
  if (hasFocusOnScreen()) return;
  const heading = document.querySelector(".task-page h1, .daily-tasks h2");
  const element = target?.isConnected === true ? target : heading;
  if (element instanceof HTMLElement) focusAndShow(element);
};
