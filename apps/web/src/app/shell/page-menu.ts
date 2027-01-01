import { createContext, useContext, useLayoutEffect } from "react";
import type { ActionItem } from "./menu-button.tsx";

/** What a page does that no command has, for 更多 in the phone layout: with a folder, or a task. */
export type PageMenu = {
  /** What the items act on: the folder's name, say. */
  readonly title: string;
  readonly groups: readonly (readonly ActionItem[])[];
};

/** How a page hands its `PageMenu` to the shell, and takes it back; undefined where there is no 更多. */
export const OfferPageMenuContext = createContext<
  ((menu: PageMenu | undefined) => void) | undefined
>(undefined);

/** For a page with a `PageMenu`: 更多 has it for as long as the page is there. */
export const useOfferPageMenu = (menu: PageMenu | undefined): void => {
  const offer = useContext(OfferPageMenuContext);
  // Each time: what the items do is of this render.
  useLayoutEffect(() => {
    offer?.(menu);
    return () => offer?.(undefined);
  });
};
