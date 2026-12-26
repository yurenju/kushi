import { useSyncExternalStore } from "react";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useVaultListing } from "./vault-listing.ts";

/** Whether a file may be at a path: false once the vault is listed without it. Renders again as the vault is listed. */
export const useMayBeThere = (): ((path: NotePath) => boolean) => {
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const provisional = useSyncExternalStore(listing.subscribe, listing.provisional);
  return (path) => {
    // As last known only, the vault may have it by now.
    if (files === undefined || provisional) return true;
    const wanted = nfc(path);
    return files.targets.some((file) => file.path === path || nfc(file.path) === wanted);
  };
};
