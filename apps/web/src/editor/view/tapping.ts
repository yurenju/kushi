import type { WindowPoint } from "./drop-line.ts";

/** How far a finger may slip, in pixels, and still be tapping rather than dragging. */
const TAP_SLOP = 10;

/** How long a finger may stay down and still be tapping: Android's long press starts here, iOS's later. */
export const TAP_MS = 400;

/**
 * How recently the page scrolled for a finger put down on it to be stopping
 * it: a page still scrolling after a flick scrolls on every frame.
 */
const SCROLLING_MS = 100;

/**
 * Does what `actionAt` gives for the element a finger taps, and the point of
 * the window it does so at, on any width of window. The tap is taken over, so the editor gets no focus, no caret and
 * no keyboard. It is taken at `touchend`, before the browser makes mouse
 * events of it: iOS places the caret by its own gesture, which only
 * cancelling the touch stops. A tap `actionAt` gives nothing for is left to
 * the browser, which places the caret; so are drags, long presses and
 * touches with more fingers, and a tap taken by what is in `root`. Returns a function that stops listening.
 */
export const attachTapping = (
  root: HTMLElement,
  actionAt: (target: EventTarget | null, point: WindowPoint) => (() => void) | undefined,
): (() => void) => {
  /** The tap in progress, until it turns out to be something else. */
  let tap:
    | { readonly act: () => void; readonly x: number; readonly y: number; readonly at: number }
    | undefined;
  let scrolledAt = -Infinity;

  const drop = () => {
    tap = undefined;
  };
  const onScroll = () => {
    scrolledAt = performance.now();
  };
  const onTouchStart = (event: TouchEvent) => {
    tap = undefined;
    const [finger] = event.touches;
    if (finger === undefined || event.touches.length > 1) return;
    const at = performance.now();
    if (at - scrolledAt < SCROLLING_MS) return;
    const act = actionAt(event.target, { x: finger.clientX, y: finger.clientY });
    if (act !== undefined) tap = { act, x: finger.clientX, y: finger.clientY, at };
  };
  const onTouchMove = (event: TouchEvent) => {
    const [finger] = event.touches;
    if (tap === undefined || finger === undefined) return;
    if (Math.hypot(finger.clientX - tap.x, finger.clientY - tap.y) > TAP_SLOP) tap = undefined;
  };
  const onTouchEnd = (event: TouchEvent) => {
    const ended = tap;
    tap = undefined;
    // A touch the browser already scrolls with cannot be cancelled.
    if (ended === undefined || !event.cancelable || event.defaultPrevented) return;
    if (performance.now() - ended.at >= TAP_MS) return;
    event.preventDefault();
    ended.act();
  };

  root.addEventListener("touchstart", onTouchStart, { passive: true });
  root.addEventListener("touchmove", onTouchMove, { passive: true });
  root.addEventListener("touchend", onTouchEnd, { passive: false });
  root.addEventListener("touchcancel", drop);
  root.addEventListener("contextmenu", drop);
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => {
    root.removeEventListener("touchstart", onTouchStart);
    root.removeEventListener("touchmove", onTouchMove);
    root.removeEventListener("touchend", onTouchEnd);
    root.removeEventListener("touchcancel", drop);
    root.removeEventListener("contextmenu", drop);
    document.removeEventListener("scroll", onScroll, { capture: true });
  };
};
