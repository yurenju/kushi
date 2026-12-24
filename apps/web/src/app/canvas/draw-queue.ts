/**
 * Draws the texts of cards (卡片) a little in each frame: the many that come
 * into view at once, as when names give way to content, would else hold up
 * the move that brings them.
 */

export type DrawQueue = {
  /** Runs `draw`: at once while this frame has time for it, or else in one of the next. Returns a function that drops it. */
  readonly add: (draw: () => void) => () => void;
  /** Whether all of it is drawn. */
  readonly empty: () => boolean;
  /** Resolves once all of it is drawn, or none can be, on a page not in sight. */
  readonly drawn: () => Promise<void>;
  /** Drops what is not drawn yet; the pane is gone. */
  readonly stop: () => void;
};

/** How much of a frame drawing may take, in milliseconds; what else a move does needs the rest. */
const PER_FRAME = 6;

export const createDrawQueue = (): DrawQueue => {
  const waiting = new Set<() => void>();
  let spent = 0;
  let frame: number | undefined;
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  const run = (draw: () => void) => {
    const started = performance.now();
    draw();
    spent += performance.now() - started;
  };
  const schedule = () => {
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      spent = 0;
      for (const draw of waiting) {
        if (spent >= PER_FRAME) break;
        waiting.delete(draw);
        run(draw);
      }
      if (waiting.size > 0) schedule();
    });
  };
  return {
    add: (draw) => {
      if (waiting.size === 0 && spent < PER_FRAME) run(draw);
      else waiting.add(draw);
      // Also after one drawn at once: the next frame has its own time.
      schedule();
      return () => waiting.delete(draw);
    },
    empty: () => waiting.size === 0,
    drawn: async () => {
      while (waiting.size > 0 && document.visibilityState === "visible") await nextFrame();
    },
    stop: () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      waiting.clear();
      spent = 0;
    },
  };
};
