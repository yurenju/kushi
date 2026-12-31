import { flushSync } from "react-dom";
import { move, wantsLessMotion } from "../../lib/motion.ts";
import { LEAVING_ATTRIBUTE, pictureOf } from "../../lib/picture.ts";

/**
 * Opens or closes the folder whose row in the file tree is `row` with
 * `toggle`, seen to: what is in it comes out from under the row, or goes back
 * under it, and the rows below make way. Closed, what was in it is gone from
 * the tree at once, and only a picture of it is still seen.
 */
export const moveFolder = (row: HTMLElement | undefined, toggle: () => void): void => {
  const item = row?.parentElement;
  if (row === undefined || item == null || wantsLessMotion()) {
    toggle();
    return;
  }
  const inFolder = (which: string) =>
    item.querySelector<HTMLElement>(`:scope > .file-tree-level${which}`);
  const isBelowWindow = (element: Element) => element.getBoundingClientRect().top > innerHeight;
  const leaving = inFolder(`[${LEAVING_ATTRIBUTE}]`);
  const level = inFolder(`:not([${LEAVING_ATTRIBUTE}])`);
  const chevron = row.querySelector("svg");
  // Both as they are now, which may be on their way.
  const heightNow = (leaving ?? level)?.getBoundingClientRect().height ?? 0;
  const turnedFrom = chevron === null ? "none" : getComputedStyle(chevron).rotate;
  const picture = level === null ? undefined : pictureOf(level, isBelowWindow).picture;
  // As far as can be seen: a long folder then moves no faster than a short one.
  const seen = Math.max(0, innerHeight - row.getBoundingClientRect().bottom);

  leaving?.remove();
  for (const animation of chevron?.getAnimations() ?? []) animation.cancel();
  flushSync(toggle);

  const opened = inFolder("");
  const way = opened === null ? "close" : "open";
  if (chevron !== null) {
    const turnedTo = getComputedStyle(chevron).rotate;
    const degrees = (rotate: string) => (rotate === "none" ? "0deg" : rotate);
    move(chevron, [{ rotate: degrees(turnedFrom) }, { rotate: degrees(turnedTo) }], way);
  }
  if (opened !== null) {
    const height = Math.min(opened.getBoundingClientRect().height, seen);
    opened.style.overflow = "clip";
    const animation = move(opened, [{ height: `${heightNow}px` }, { height: `${height}px` }], way);
    const end = () => opened.style.removeProperty("overflow");
    animation.addEventListener("finish", end);
    return;
  }
  if (picture === undefined) return;
  picture.style.overflow = "clip";
  row.after(picture);
  const from = Math.min(heightNow, seen);
  const animation = move(picture, [{ height: `${from}px` }, { height: "0px" }], way);
  animation.addEventListener("finish", () => picture.remove());
};
