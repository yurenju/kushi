/**
 * The canvases (白板) open in the vault, by path. One open in several panes
 * (窗格) is one here: its contents, the steps to undo and its saving are its
 * own, and each pane has a view of it (`CanvasSession`).
 */
import { createContext, useContext } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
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

/** Around the panes of the vault open. */
export const OpenCanvasesContext = createContext<OpenCanvases | undefined>(undefined);

export const useOpenCanvases = (): OpenCanvases =>
  useContext(OpenCanvasesContext) ?? panic("useOpenCanvases outside an open vault");
