import { createContext, useContext } from "react";
import { panic } from "../../lib/result/index.ts";

/**
 * Asks the file tree to list the vault again, for when Kushi itself added a
 * file (a conflict copy).
 */
export type TreeListing = {
  readonly relist: () => void;
  /** Calls `listener` on each `relist`. Returns a function that unsubscribes. */
  readonly onRelist: (listener: () => void) => () => void;
};

export const createTreeListing = (): TreeListing => {
  const listeners = new Set<() => void>();
  return {
    relist: () => {
      for (const listener of listeners) listener();
    },
    onRelist: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};

/** The root route provides it along with the open vault. */
export const TreeListingContext = createContext<TreeListing | undefined>(undefined);

export const useTreeListing = (): TreeListing =>
  useContext(TreeListingContext) ?? panic("useTreeListing outside an open vault");
