import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";
import { taskCheckId } from "./task-check.tsx";

/**
 * What tells the row of the task `id` from others on the page: a subtask on
 * a day has one in its day's group, and one under its parent, `within` the
 * row of the task that was opened.
 */
export const rowIdOf = (id: string, within: string | undefined): string =>
  within === undefined ? id : `${within}--${id}`;

/**
 * The boxes of the rows after the row `rowId` on the page, then of those
 * before it, the nearest first: the first one left takes the focus once the
 * row is gone, and maybe others with it.
 */
export const boxesBeside = (rowId: string): readonly Element[] => {
  const boxes = Array.from(document.querySelectorAll(".task-check"));
  const at = boxes.findIndex((box) => box.id === taskCheckId(rowId));
  return [...boxes.slice(at + 1), ...boxes.slice(0, Math.max(at, 0)).toReversed()];
};

/**
 * Puts the focus on the first of `targets` still there, or on the heading of
 * the tasks when none is, if what had it is gone.
 */
export const focusOnTasks = (targets: readonly Element[]): void => {
  if (hasFocusOnScreen()) return;
  const heading = document.querySelector(".task-page h1, .main-note-top h1, .daily-tasks h2");
  const element = targets.find(({ isConnected }) => isConnected) ?? heading;
  if (element instanceof HTMLElement) focusAndShow(element);
};
