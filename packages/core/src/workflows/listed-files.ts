import type { VaultFiles } from "../core/links/index.ts";

/** What files the vault holds, as it was last listed. */
export type ListedFiles = {
  /** Every file, for the links and what a canvas names; undefined until there is a listing, or what it was last known to hold. */
  readonly files: () => VaultFiles | undefined;
  /**
   * Whether all this is only as the vault was last known, its first listing
   * not done yet: what is missing may be there all the same, so nothing
   * remembered is to be forgotten for it, nor said to be gone.
   */
  readonly provisional: () => boolean;
  /**
   * Calls `listener` each time a listing is done, and when what the vault was
   * last known to hold is there before the first is. Returns a function that unsubscribes.
   */
  readonly subscribe: (listener: () => void) => () => void;
};
