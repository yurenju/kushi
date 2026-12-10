import { keyboardInset } from "../core/index.ts";

/**
 * The part of the window the reader can see, which an on-screen keyboard
 * shrinks from below. Passed in so tests can play the keyboard.
 */
export type Viewport = {
  /** CSS pixels an on-screen keyboard covers at the bottom; 0 when none is up. */
  readonly keyboardInset: () => number;
  /** The visible band of the window, in client coordinates. */
  readonly visibleArea: () => { readonly top: number; readonly bottom: number };
  /** Calls `listener` whenever the visible area changes size; returns a function that stops. */
  readonly onResize: (listener: () => void) => () => void;
};

/** The window's visual viewport, which a virtual keyboard shrinks on iOS and Android. */
export const windowViewport = (): Viewport => {
  const visual = window.visualViewport;
  if (visual === null) {
    return {
      keyboardInset: () => 0,
      visibleArea: () => ({ top: 0, bottom: window.innerHeight }),
      onResize: (listener) => {
        window.addEventListener("resize", listener);
        return () => window.removeEventListener("resize", listener);
      },
    };
  }
  return {
    keyboardInset: () =>
      keyboardInset({
        layoutHeight: window.innerHeight,
        visualHeight: visual.height,
        scale: visual.scale,
      }),
    visibleArea: () => ({ top: visual.offsetTop, bottom: visual.offsetTop + visual.height }),
    onResize: (listener) => {
      visual.addEventListener("resize", listener);
      return () => visual.removeEventListener("resize", listener);
    },
  };
};
