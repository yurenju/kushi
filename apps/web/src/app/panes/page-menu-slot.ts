import { createContext, useContext } from "react";

const PageMenuSlotContext = createContext<HTMLElement | null>(null);
export const PageMenuSlotProvider = PageMenuSlotContext.Provider;

/**
 * Where in a dialog's head a task has its ⋯, for a portal: what is in the
 * menu acts on what the page alone knows, a title half typed, say. None on a
 * page, which has it in 更多 (`useOfferPageMenu`).
 */
export const usePageMenuSlot = (): HTMLElement | null => useContext(PageMenuSlotContext);
