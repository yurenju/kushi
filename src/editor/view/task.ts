import { LINE_CLASS, lineElementsOf } from "./dom-position.ts";
import { SOURCE_ATTRIBUTE, TASK_MARK_CLASS } from "./render.ts";

/**
 * Calls `onToggle` with the line of a task whose box is clicked. The press
 * is taken over, so the caret does not move and the editor keeps its
 * focus. While a task shows its source (the caret at its start) there is no
 * box, and a click places the caret as usual. Returns a function that stops
 * listening.
 */
export const attachTaskToggling = (
  root: HTMLElement,
  onToggle: (line: number) => void,
): (() => void) => {
  /** The line element of the box `event` is on, if it is on one. */
  const boxLineOf = (event: MouseEvent): HTMLElement | undefined => {
    if (event.button !== 0 || !(event.target instanceof Element)) return undefined;
    const mark = event.target.closest(`.${TASK_MARK_CLASS}`);
    const line = mark?.closest<HTMLElement>(`.${LINE_CLASS}`);
    if (line == null || !root.contains(line) || line.hasAttribute(SOURCE_ATTRIBUTE)) {
      return undefined;
    }
    return line;
  };
  const onMouseDown = (event: MouseEvent) => {
    if (boxLineOf(event) !== undefined) event.preventDefault();
  };
  const onClick = (event: MouseEvent) => {
    const line = boxLineOf(event);
    if (line === undefined) return;
    event.preventDefault();
    onToggle(lineElementsOf(root).indexOf(line));
  };
  root.addEventListener("mousedown", onMouseDown);
  root.addEventListener("click", onClick);
  return () => {
    root.removeEventListener("mousedown", onMouseDown);
    root.removeEventListener("click", onClick);
  };
};
