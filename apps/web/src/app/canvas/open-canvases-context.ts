import { createContext, useContext } from "react";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { OpenCanvases } from "@kushi/core/workflows/canvas/open-canvases.ts";

/** Around the panes of the vault open. */
export const OpenCanvasesContext = createContext<OpenCanvases | undefined>(undefined);

export const useOpenCanvases = (): OpenCanvases =>
  useContext(OpenCanvasesContext) ?? panic("useOpenCanvases outside an open vault");
