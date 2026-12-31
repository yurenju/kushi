/** When a canvas (白板) rests somewhere, rather than passing over it. */
import {
  type CanvasState,
  centerOf,
  distance,
  shownArea,
  toScreen,
} from "@kushi/core/core/canvas/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";

/** How often, while the view moves, it is looked at whether it still does. */
const LOOK_MS = 150;

/** Moved less than this since the last look, in pixels on the screen and as a factor of the zoom, it rests: a slow move is one that reads along. */
const REST_DISTANCE = 60;
const REST_ZOOM = 1.1;

const movedLittle = (from: CanvasState, to: CanvasState): boolean => {
  const middle = centerOf(shownArea(from.view, from.size));
  const factor = to.view.zoom / from.view.zoom;
  return (
    distance(toScreen(from.view, middle), toScreen(to.view, middle)) < REST_DISTANCE &&
    factor < REST_ZOOM &&
    factor > 1 / REST_ZOOM
  );
};

/**
 * Calls `rested` each time the view of `store` rests: at once where it
 * opens, and when what lies there changed under it; after a move, once it
 * hardly moves anymore. Returns a function that stops it.
 */
export const onRest = (store: CanvasStore, clock: Clock, rested: () => void): (() => void) => {
  let restedAt: CanvasState | undefined;
  let lookedAt = store.state();
  let cancel: (() => void) | undefined;

  const rest = () => {
    restedAt = store.state();
    rested();
  };
  const lookLater = () => {
    lookedAt = store.state();
    cancel = clock.after(LOOK_MS, () => {
      cancel = undefined;
      const now = store.state();
      if (now.flight === undefined && movedLittle(lookedAt, now)) rest();
      else lookLater();
    });
  };
  const changed = () => {
    const now = store.state();
    if (now.size.width <= 0 || cancel !== undefined) return;
    if (restedAt === undefined) {
      rest();
      return;
    }
    if (now.view !== restedAt.view) lookLater();
    else if (now.canvas !== restedAt.canvas || now.size !== restedAt.size) rest();
  };
  changed();
  const unsubscribe = store.subscribe(changed);
  return () => {
    unsubscribe();
    cancel?.();
  };
};
