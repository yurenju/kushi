import { useSyncExternalStore } from "react";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useVaultListing } from "./vault-listing.ts";

/** Whether a file may be at `path`: false once the vault is listed without it, and with no path. */
export const useMayBeThere = (path: NotePath | undefined): boolean => {
  const listing = useVaultListing();
  return useSyncExternalStore(listing.subscribe, () => {
    if (path === undefined) return false;
    const files = listing.files();
    // As last known only, the vault may have it by now.
    if (files === undefined || listing.provisional()) return true;
    const wanted = nfc(path);
    return files.targets.some((file) => file.path === path || nfc(file.path) === wanted);
  });
};
