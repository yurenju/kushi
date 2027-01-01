import { createContext, useContext, useLayoutEffect } from "react";
import type { NodeId } from "@kushi/core/core/panes/index.ts";
import { usePaneId } from "../panes/panes.tsx";
import type { ActionItem } from "./menu-button.tsx";

/** What a page does that no command has, for 更多 in the phone layout: with a folder, or a task. */
export type PageMenu = {
  /** What the items act on: the folder's name, say. */
  readonly title: string;
  readonly groups: readonly (readonly ActionItem[])[];
};

/** How the page of a pane hands its `PageMenu` to the shell, and takes it back; undefined where there is no 更多. */
export const OfferPageMenuContext = createContext<
  ((pane: NodeId, menu: PageMenu | undefined) => void) | undefined
>(undefined);

/** For a page with a `PageMenu`: 更多 has it for as long as the page is there. */
export const useOfferPageMenu = (menu: PageMenu | undefined): void => {
  const offer = useContext(OfferPageMenuContext);
  const pane = usePaneId();
  // Each time: what the items do is of this render.
  useLayoutEffect(() => {
    offer?.(pane, menu);
    return () => offer?.(pane, undefined);
  });
};
