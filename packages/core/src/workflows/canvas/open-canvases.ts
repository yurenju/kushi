/**
 * The canvases (白板) open in the vault, by path. One open in several panes
 * (窗格) is one here: its contents, the steps to undo and its saving are its
 * own, and each pane has a view of it (`CanvasSession`).
 */
import type { NotePath } from "../../core/vault/index.ts";
import type { CanvasFile } from "./canvas-session.ts";

export type OpenCanvases = {
  /** The canvas open whose file is at `path` now. */
  readonly at: (path: NotePath) => CanvasFile | undefined;
  /** `canvas` is open from now on. Returns a function that says it no longer is. */
  readonly add: (canvas: CanvasFile) => () => void;
};

export const createOpenCanvases = (): OpenCanvases => {
  const open = new Set<CanvasFile>();
  return {
    at: (path) => [...open].find((canvas) => canvas.path() === path),
    add: (canvas) => {
      open.add(canvas);
      return () => void open.delete(canvas);
    },
  };
};
