import type { TypingArea } from "../../editor/view/index.ts";
import { scrollerOf } from "../panes/pane-scroll.ts";
import { inPhoneLayout } from "./phone-layout.ts";
import { onTouchScreen } from "./touch-screen.ts";
import { onVisibleAreaChange, zoomedIn } from "./visible-area.ts";

/** What floats over the bottom of the note in `pane`: notices, the update bar and a phone's buttons, and what is of 重複的字詞 there. */
const floating = (pane: HTMLElement | null): readonly Element[] => [
  ...document.querySelectorAll(".notice-area, .update-bar, .phone-bar"),
  ...(pane?.parentElement?.querySelectorAll(":scope > :is(.repeated-words-bar, .word-step)") ?? []),
];

/** Where `element` starts to cover the note; nowhere while it is empty or hidden. */
const topOf = (element: Element): number => {
  const { top, height } = element.getBoundingClientRect();
  return height > 0 && getComputedStyle(element).visibility === "visible" ? top : Infinity;
};

/**
 * Whether the note is typed in with a phone's keyboard: in the phone layout,
 * or with a finger (a tablet, a phone on its side).
 */
const onPhoneKeyboard = (): boolean => inPhoneLayout() || onTouchScreen();

/**
 * The part of the window text at `element` is typed in (`TypingArea` of the
 * editor). In a pane (窗格): under its top bar, above a phone's keyboard and
 * what floats over the note there. On a computer, the page stays put for the
 * mouse. In a Bottom Sheet or the dialog of a task, which are over the panes
 * and the notices: the part of it that shows, and it scrolls.
 */
export const typingAreaAt = (element: HTMLElement): TypingArea => {
  const box = element.closest<HTMLElement>(".bottom-sheet-body, .task-dialog-body");
  return box === null ? areaInPane(element.closest<HTMLElement>(".pane")) : areaInBox(box);
};

/** Where a top bar ends, also while it is out of the way (沉浸): a place in the note is told from there. */
const barBottom = (bar: Element): number => {
  const [, by = "0"] = getComputedStyle(bar).translate.split(" ");
  return bar.getBoundingClientRect().bottom - (Number.parseFloat(by) || 0);
};

/** `pane` is null for an editor on its own, as in its tests: all of the window. */
const areaInPane = (pane: HTMLElement | null): TypingArea => ({
  scroller: () => (pane === null ? undefined : scrollerOf(pane)),
  now: () => {
    const viewport = window.visualViewport;
    if (viewport === null) return undefined;
    const bar = pane?.querySelector(".top-bar");
    return {
      top: Math.max(viewport.offsetTop, bar ? barBottom(bar) : 0),
      bottom: Math.min(
        viewport.offsetTop + viewport.height,
        (pane === null ? undefined : scrollerOf(pane))?.getBoundingClientRect().bottom ?? Infinity,
        ...floating(pane).map(topOf),
      ),
    };
  },
  followsPress: onPhoneKeyboard,
  onChange: (listener) => {
    const stop = onVisibleAreaChange(() => {
      // Zoomed in on a computer's trackpad, the visible area moves because
      // someone looks elsewhere, not because of a keyboard.
      const viewport = window.visualViewport;
      if (onPhoneKeyboard() || viewport === null || !zoomedIn(viewport)) listener();
    });
    const resized = new ResizeObserver(listener);
    for (const over of floating(pane)) resized.observe(over);
    return () => {
      stop();
      resized.disconnect();
    };
  },
});

const areaInBox = (box: HTMLElement): TypingArea => ({
  scroller: () => box,
  now: () => {
    const { top, bottom } = box.getBoundingClientRect();
    return { top, bottom };
  },
  followsPress: onPhoneKeyboard,
  onChange: (listener) => {
    // The keyboard under a sheet leaves it less room.
    const resized = new ResizeObserver(listener);
    resized.observe(box);
    return () => resized.disconnect();
  },
});
