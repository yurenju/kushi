import { flushSync } from "react-dom";
import { move, wantsLessMotion } from "../../lib/motion.ts";
import { LEAVING_ATTRIBUTE } from "../../lib/picture.ts";

/** On the shell while its sidebar moves, and on the panes that then reach under it: "open" or "close" (vault.css). */
const MOVING_ATTRIBUTE = "data-sidebar-moves";

/** What the text of a page is in, centred: the page moves with it. */
const COLUMN =
  ":is(.note-name-column, .kushi-editor, .task-page, .settings-page, .activity-log, .trash-page, .main-hint)";

/** The animations under way in each shell. */
const underWay = new WeakMap<HTMLElement, readonly Animation[]>();

const leftOf = (element: Element): number => element.getBoundingClientRect().left;

/** Where what is read in `page` starts, as it is seen now. */
const startOf = (page: Element): number => {
  // What is on a canvas stays where it is on it, and the canvas starts where the page does.
  const column = page.querySelector(".canvas-pane") === null ? page.querySelector(COLUMN) : null;
  if (column === null) return leftOf(page);
  return leftOf(column) + Number.parseFloat(getComputedStyle(column).paddingInlineStart);
};

/** Where everything is that moves with the sidebar, but for the sidebar. */
const places = (shell: HTMLElement): ReadonlyMap<Element, number> => {
  const all = (selector: string) => [
    ...shell.querySelectorAll(`.pane-place:not([hidden]) > .pane > ${selector}`),
  ];
  return new Map([
    ...all(".app-main").map((page) => [page, startOf(page)] as const),
    ...all(".top-bar > *").map((item) => [item, leftOf(item)] as const),
    ...[...shell.querySelectorAll(".pane-edge")].map((line) => [line, leftOf(line)] as const),
  ]);
};

/** Has the sidebar of `shell`, and what moves with it, be where it ends up at once. */
export const settleSidebar = (shell: HTMLElement): void => {
  for (const animation of underWay.get(shell) ?? []) animation.cancel();
  underWay.delete(shell);
  for (const each of [shell, ...shell.querySelectorAll(`.pane[${MOVING_ATTRIBUTE}]`)]) {
    each.removeAttribute(MOVING_ATTRIBUTE);
  }
  const sidebar = shell.querySelector<HTMLElement>(`.sidebar[${LEAVING_ATTRIBUTE}]`);
  if (sidebar === null) return;
  sidebar.removeAttribute(LEAVING_ATTRIBUTE);
  sidebar.inert = false;
};

/**
 * Opens or closes the sidebar of `shell` with `toggle`, seen to: it slides in
 * from the window's left, or back out, and what is in the panes moves along
 * to where it goes. The text is laid out in its new width from the start, so
 * its lines break once. Closed, the sidebar can no longer be used.
 */
export const moveSidebar = (shell: HTMLElement | null, toggle: () => void): void => {
  const sidebar = shell?.querySelector<HTMLElement>(".sidebar") ?? null;
  if (shell === null || sidebar === null || wantsLessMotion()) {
    toggle();
    return;
  }
  const before = places(shell);
  // How far out of the window it is, which may be on its way.
  const { left, width } = sidebar.getBoundingClientRect();
  const out = width === 0 ? undefined : left;
  settleSidebar(shell);
  const closes = !sidebar.hidden;
  const wide = closes ? sidebar.offsetWidth : 0;

  flushSync(toggle);

  const way = closes ? "close" : "open";
  shell.setAttribute(MOVING_ATTRIBUTE, way);
  if (closes) {
    sidebar.setAttribute(LEAVING_ATTRIBUTE, "");
    sidebar.inert = true;
  } else {
    // What is in the first pane comes from where the sidebar is now.
    const start = leftOf(sidebar) + sidebar.offsetWidth;
    for (const pane of shell.querySelectorAll(".pane-place:not([hidden]) > .pane")) {
      if (Math.abs(leftOf(pane) - start) < 1) pane.setAttribute(MOVING_ATTRIBUTE, way);
    }
  }
  const away = -(closes ? wide : sidebar.offsetWidth);
  const slide = closes
    ? move(sidebar, [{ translate: `${out ?? 0}px 0` }, { translate: `${away}px 0` }], way)
    : move(sidebar, [{ translate: `${out ?? away}px 0` }, { translate: "0 0" }], way);
  const along = [...places(shell)].flatMap(([element, now]) => {
    const was = before.get(element);
    if (was === undefined || Math.abs(was - now) < 1) return [];
    return [move(element, [{ translate: `${was - now}px 0` }, { translate: "0 0" }], way)];
  });
  underWay.set(shell, [slide, ...along]);
  slide.addEventListener("finish", () => settleSidebar(shell));
};
