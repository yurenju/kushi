/**
 * The canvases (白板) on screen now, for what reads it from outside: the
 * snapshot, in tests and for agents under `pnpm dev`. The app itself never
 * reads it.
 */
import type { EditorView } from "../../editor/view/index.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";
import type { DrawQueue } from "./draw-queue.ts";

export type PaneOnScreen = {
  readonly element: HTMLElement;
  readonly store: CanvasStore;
  /** What is still to be drawn of the cards' texts. */
  readonly drawing: DrawQueue;
  /** What the note of a file the canvas names is called (筆記標題), when not by its file name. */
  readonly titleOf: (file: string) => string | undefined;
  /** Whether there are changes not yet written to its file. */
  readonly unsaved: () => boolean;
  /** The editor of the card being written in. */
  readonly editor: () => EditorView | undefined;
  /** Whether something is being composed, in that editor or in the box of a label. */
  readonly composing: () => boolean;
};

/**
 * The tools dev builds give agents (dev-canvas.ts), loaded on the side;
 * production builds neither load nor bundle them, which
 * `scripts/verify-dist.ts` checks.
 */
const devCanvas = import.meta.env.DEV ? import("../dev-canvas.ts") : undefined;

/** Every canvas open, the last to come at the end. */
const shown: PaneOnScreen[] = [];

/** `pane` is on screen from now on. Returns a function that says it is gone. */
export const showPane = (pane: PaneOnScreen): (() => void) => {
  shown.push(pane);
  const toAgents = devCanvas?.then(({ showToAgents }) =>
    shown.includes(pane) ? showToAgents() : undefined,
  );
  return () => {
    shown.splice(shown.indexOf(pane), 1);
    void toAgents?.then((takeBack) => takeBack?.());
  };
};

/** Every canvas open, those hidden for want of room too. */
export const panesOnScreen = (): readonly PaneOnScreen[] => shown;

/** The one in the pane in use (正在用的窗格), or else the last to come. */
export const paneOnScreen = (): PaneOnScreen | undefined =>
  shown.find(({ element }) => element.closest('.pane[data-used="true"]') !== null) ?? shown.at(-1);
