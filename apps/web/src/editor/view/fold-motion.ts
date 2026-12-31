import { move, type Way, wantsLessMotion } from "../../lib/motion.ts";
import { FIGURES_CLASS } from "./dom-position.ts";
import { NOTE_EMBED_FOLD_CLASS, NOTE_EMBED_TITLE_CLASS } from "./note-embeds.ts";
import { CALLOUT_TOGGLE_CLASS } from "./render.ts";
import { foldToggleOf } from "./section-folds.ts";

/** What is beside a line that folds, and stays with it: a callout's chevron, the title over an embed's line. */
const STAYING = `.${CALLOUT_TOGGLE_CLASS}, .${NOTE_EMBED_TITLE_CLASS}`;

/** How far what is under the line pressed moves, in px: little, as it is being read. */
const DISTANCE = 12;
/** How faint what was in sight already starts; what was folded away starts unseen. */
const FAINT = 0.25;

/**
 * What moves as a heading, a list item, a callout or a note embedded is folded
 * or unfolded by a press on it (動態 in docs/design-system.md). The page is drawn as it ends
 * up at once, and what is under the line pressed comes to its place from a
 * little way off: from below as it folds, from above as it unfolds.
 */
export type FoldMotion = {
  /** Folds or unfolds what the line `title` is the first of with `toggle`, moving what is in sight. */
  readonly play: (title: HTMLElement, toggle: () => void) => void;
  /** Has everything where it ends up, at once: something else is being done. */
  readonly finish: () => void;
  /** How far below where it ends up `node` is drawn now, in px of its own. */
  readonly offsetOf: (node: Node) => number;
};

/**
 * What is drawn under `title` in `root` and in the window: whole lines, and
 * what holds several. Of a callout or an embed that `title` is in, what is under it there
 * comes first. Not the title's own images, nor the chevron or an embed's title, which stay.
 */
const drawnUnder = (root: HTMLElement, title: HTMLElement): HTMLElement[] => {
  const found: HTMLElement[] = [];
  for (let at: Element = title; at !== root && at.parentElement !== null; at = at.parentElement) {
    for (let next = at.nextElementSibling; next !== null; next = next.nextElementSibling) {
      const isOfTitle = next === title.nextElementSibling && next.classList.contains(FIGURES_CLASS);
      if (!(next instanceof HTMLElement) || isOfTitle || next.hasAttribute("hidden")) continue;
      if (next.matches(STAYING)) continue;
      const { top, bottom } = next.getBoundingClientRect();
      if (top === bottom) continue;
      if (top > innerHeight) return found;
      if (bottom >= 0) found.push(next);
    }
  }
  return found;
};

/** The chevron of `title`, in its line or, a callout's or an embed's, beside it. */
const chevronOf = (title: HTMLElement): HTMLElement | undefined =>
  foldToggleOf(title) ??
  title.parentElement?.querySelector<HTMLElement>(
    `:scope > .${CALLOUT_TOGGLE_CLASS}, :scope > .${NOTE_EMBED_TITLE_CLASS} > .${NOTE_EMBED_FOLD_CLASS}`,
  ) ??
  undefined;

const rotationOf = (chevron: HTMLElement): string => getComputedStyle(chevron, "::before").rotate;

/** The motion of what folds in `root`, an editor's text. */
export const createFoldMotion = (root: HTMLElement): FoldMotion => {
  let turning: Animation | undefined;
  let moving = new Map<HTMLElement, Animation>();

  const finish = () => {
    turning?.cancel();
    turning = undefined;
    for (const animation of moving.values()) animation.cancel();
    moving = new Map();
  };

  const play = (title: HTMLElement, toggle: () => void) => {
    if (wantsLessMotion()) {
      finish();
      toggle();
      return;
    }
    const chevron = chevronOf(title);
    const turnedFrom = chevron && rotationOf(chevron);
    const expanded = chevron?.ariaExpanded;
    // On its way still, it goes back from where it is.
    const midway = new Map<HTMLElement, Keyframe>();
    for (const [element, { playState }] of moving) {
      if (playState === "finished") continue;
      const { translate, opacity } = getComputedStyle(element);
      midway.set(element, { translate, opacity });
    }
    finish();
    const before = new Set(drawnUnder(root, title));
    toggle();
    if (chevron === undefined || turnedFrom === undefined) return;
    if (chevron.ariaExpanded === expanded) return;
    const turnedTo = rotationOf(chevron);
    const folds = chevron.ariaExpanded === "false";
    const way: Way = folds ? "close" : "open";
    turning = move(chevron, [{ rotate: turnedFrom }, { rotate: turnedTo }], way, "::before");
    for (const element of drawnUnder(root, title)) {
      const opacity = folds || before.has(element) ? FAINT : 0;
      const from = { translate: `0 ${folds ? DISTANCE : -DISTANCE}px`, opacity };
      moving.set(element, move(element, [midway.get(element) ?? from, {}], way));
    }
  };

  const offsetOf = (node: Node) => {
    for (const element of moving.keys()) {
      if (!element.contains(node)) continue;
      const [, down] = getComputedStyle(element).translate.split(" ");
      return down === undefined ? 0 : Number.parseFloat(down);
    }
    return 0;
  };

  return { play, finish, offsetOf };
};
