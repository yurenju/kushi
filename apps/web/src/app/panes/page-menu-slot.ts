import { createContext, useContext } from "react";

const PageMenuSlotContext = createContext<HTMLElement | null>(null);
export const PageMenuSlotProvider = PageMenuSlotContext.Provider;

/**
 * Where in the pane's top bar a page has a ⋯ of its own, for a portal: what is
 * in the menu acts on what the page alone knows, a title half typed, say.
 */
export const usePageMenuSlot = (): HTMLElement | null => useContext(PageMenuSlotContext);
