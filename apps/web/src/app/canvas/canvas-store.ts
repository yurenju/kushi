/**
 * The state of an open canvas (白板), between the gesture state machine
 * (`stepCanvas`), which decides everything, and the screen. It adds only
 * what needs a browser: the frames an animation goes by.
 */
import {
  type CanvasDocument,
  type CanvasEvent,
  type CanvasState,
  openCanvas,
  type Size,
  stepCanvas,
  type View,
} from "@kushi/core/core/canvas/index.ts";

export type CanvasStore = {
  readonly state: () => CanvasState;
  /** Calls `listener` after each event. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /** Tells the state machine of an event; gives the state it came to. */
  readonly send: (event: CanvasEvent) => CanvasState;
  /** The pane is this large. The first size it has with something on the canvas decides the first view, when no place was kept. */
  readonly measured: (size: Size) => void;
  /** Resolves once no animation goes on, at once when none does. */
  readonly still: () => Promise<void>;
  /** Stops drawing frames; the pane is gone. */
  readonly stop: () => void;
};

/** An animation is not played for someone who asked for less motion, nor on a page not in sight, which draws no frames. */
const animates = (): boolean =>
  !matchMedia("(prefers-reduced-motion: reduce)").matches && document.visibilityState === "visible";

/** The canvas of `document` open at `place`, where the person last was on it, or showing all of it. */
export const createCanvasStore = (
  document: CanvasDocument,
  place: View | undefined,
): CanvasStore => {
  let state = openCanvas(document.canvas, { width: 0, height: 0 }, place, document);
  let placed = place !== undefined;
  let frame: number | undefined;
  const listeners = new Set<() => void>();
  let whenStill = Promise.withResolvers<void>();
  whenStill.resolve();

  const set = (next: CanvasState) => {
    state = next;
    for (const listener of listeners) listener();
  };

  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    whenStill.resolve();
  };

  /** Draws the next frame of the view's way, for as long as it is on one. */
  const goOn = () => {
    if (state.flight === undefined) {
      stop();
      return;
    }
    if (!animates()) {
      set(stepCanvas(state, { type: "tick", time: Infinity }));
      stop();
      return;
    }
    if (frame !== undefined) return;
    whenStill = Promise.withResolvers();
    const draw = (time: number) => {
      set(stepCanvas(state, { type: "tick", time }));
      if (state.flight === undefined) stop();
      else frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
  };

  const send = (event: CanvasEvent): CanvasState => {
    const next = stepCanvas(state, event);
    if (!placed && next.canvas.nodes.length > 0 && next.size.width > 0 && next.size.height > 0) {
      placed = true;
      // Shown whole once there is something on it, and a pane to show it in; what is put there by hand is where it was put.
      if (event.type === "resize" || event.type === "canvas" || event.type === "shared") {
        const { view, detail } = openCanvas(next.canvas, next.size);
        set({ ...next, view, detail });
        return state;
      }
    }
    if (next !== state) set(next);
    goOn();
    return next;
  };

  return {
    state: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    send,
    measured: (size) => void send({ type: "resize", size }),
    still: () => whenStill.promise,
    stop,
  };
};
