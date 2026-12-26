import {
  canvasSnapshot,
  type CanvasMismatch,
  type CanvasSnapshot,
  cardsLoaded,
  checkCanvas,
  rectInClient,
  settled,
  toClient,
} from "./canvas/snapshot.ts";

// Dev builds only: the app loads this module with a dynamic import under
// `import.meta.env.DEV`, so a production build neither loads nor bundles
// it, nor the snapshot module it imports (scripts/verify-dist.ts checks).

/**
 * The canvas (白板) on screen as `globalThis.kushiDevCanvas` gives it to
 * agents under `pnpm dev` (docs/agents/testing.md), to call from
 * Playwright's `page.evaluate`. It only reads: what changes the canvas is
 * done with the real mouse, fingers and keys.
 */
export type DevCanvas = {
  /** What it shows, read from its DOM (`canvasSnapshot`). */
  readonly snapshot: () => CanvasSnapshot;
  /** How the screen is not what the model says: none when they agree (`checkCanvas`). */
  readonly check: () => readonly CanvasMismatch[];
  /** Resolves once no animation goes on and all is drawn. */
  readonly settled: () => Promise<void>;
  /** Resolves once these cards show what they are to show, or why they cannot. */
  readonly loaded: (...ids: readonly string[]) => Promise<void>;
  /** Where a canvas point is in the window, to point the mouse at. */
  readonly toClient: typeof toClient;
  /** Where a card or a group is in the window, by its id, in sight or not. */
  readonly rectOf: typeof rectInClient;
};

declare global {
  var kushiDevCanvas: DevCanvas | undefined;
}

/** How many canvases are open: the one it is about is `paneOnScreen`. */
let open = 0;

/** Gives agents the canvas on screen as `globalThis.kushiDevCanvas`; returns a function that takes it back. */
export const showToAgents = (): (() => void) => {
  const shown: DevCanvas = {
    snapshot: canvasSnapshot,
    check: checkCanvas,
    settled,
    loaded: cardsLoaded,
    toClient,
    rectOf: rectInClient,
  };
  open += 1;
  globalThis.kushiDevCanvas = shown;
  return () => {
    open -= 1;
    if (open === 0) Reflect.deleteProperty(globalThis, "kushiDevCanvas");
  };
};
