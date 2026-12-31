import { useId } from "react";
import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";

/**
 * A place that lists tasks: the task page, or the top of a note, in one pane
 * (窗格). One task can be in several of them at once, so what is of a row there
 * has the place in its ID, and the focus is looked for in the place alone.
 */
export type TaskPlace = string;

export const useTaskPlace = (): TaskPlace => useId();

/**
 * What tells the row of the task `id` in `place` from every other on the page:
 * a subtask on a day has one in its day's group, and one under its parent,
 * `within` the row of the task that was opened. It is the row's own ID in the
 * document, and what the IDs of the things in it are made of.
 */
export const rowIdOf = (place: TaskPlace, id: string, within: string | undefined): string =>
  within === undefined ? `${place}task-${id}` : `${place}task-${within}--${id}`;

/** The ID of the box in the row `rowId` (`rowIdOf`) in the document, for who puts the focus on it. */
export const taskCheckId = (rowId: string): string => `${rowId}-check`;

/** The pane in use (正在用的窗格), which the focus is not taken out of. */
const paneInUse = (): Element | null => document.querySelector('.pane[data-used="true"]');

/** The elements that tasks are listed in, each with a heading of them first. */
const PLACE = ".task-page, .daily-tasks";
/** The place in `pane` the focus can be in: in the dialog of a task while it is open, not behind it. */
const placeIn = (pane: Element | null): Element | null | undefined =>
  pane?.querySelector(".task-dialog:not([data-leaving]) .daily-tasks") ??
  pane?.querySelector(PLACE);
const headingIn = (place: Element | null | undefined): Element[] => {
  const heading = place?.querySelector("h1, h2") ?? null;
  return heading === null ? [] : [heading];
};

/**
 * The boxes of the rows after the row `rowId` in its place, then of those
 * before it, the nearest first, and the heading there: the first one left
 * takes the focus once the row is gone, and maybe others with it.
 */
export const besideRow = (rowId: string): readonly Element[] => {
  // The task of the page itself may have no row there: any will do.
  const place = (document.getElementById(rowId) ?? placeIn(paneInUse()))?.closest(PLACE);
  const boxes = Array.from(place?.querySelectorAll(".task-check") ?? []);
  const at = boxes.findIndex((box) => box.id === taskCheckId(rowId));
  return [
    ...boxes.slice(at + 1),
    ...boxes.slice(0, Math.max(at, 0)).toReversed(),
    ...headingIn(place),
  ];
};

/**
 * Puts the focus on the first of `targets` still there, if what had it is
 * gone; when none is, or they are in a pane the person has left since, on the
 * heading of the tasks in the pane in use.
 */
export const focusOnTasks = (targets: readonly Element[]): void => {
  if (hasFocusOnScreen()) return;
  const pane = paneInUse();
  const element = [...targets, ...headingIn(placeIn(pane))].find(
    (target) => target.isConnected && pane?.contains(target) === true,
  );
  if (element instanceof HTMLElement) focusAndShow(element);
};
