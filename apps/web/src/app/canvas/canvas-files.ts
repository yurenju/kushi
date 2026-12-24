/** The files of the vault a canvas (白板) shows. */
import { createContext, useContext, useSyncExternalStore } from "react";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import { nfc, type NotePath, type Vault } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { ComingBack } from "../vault/coming-back.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/**
 * How far what a card shows has come: `named`, only its name shows, as for
 * every card zoomed out that far; `unread`, only its name, for the view does
 * not rest there yet or it is being read; `loading`, it is read but not
 * drawn; `shown`, all there is to show is there; `offline`, this device has
 * none of it; `missing`, there is no such file; `failed`, it is not what it
 * should be, or could not be read.
 */
export type CardContent =
  | "named"
  | "unread"
  | "loading"
  | "shown"
  | "offline"
  | "missing"
  | "failed";

/** The file a canvas writes as `file`, a path from the vault's root, found as a link finds it: case aside. */
export const fileAt = (files: VaultFiles, file: string): NotePath | undefined =>
  files.linkIndex.byPath.get(file.toLowerCase()) ??
  files.linkIndex.byPath.get(nfc(file).toLowerCase());

/** Whether a file a canvas names is in the vault; `unknown` while the vault is first listed. */
export type FoundFile = NotePath | "missing" | "unknown";

/** Finds the files the canvas names, again each time the vault is listed. */
export const useCanvasFiles = (): ((file: string) => FoundFile) => {
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  return (file) => {
    const path = files === undefined ? undefined : fileAt(files, file);
    if (path !== undefined) return path;
    return files === undefined || listing.provisional() ? "unknown" : "missing";
  };
};

/** `useCanvasFiles` once for all the cards of a canvas. */
export const FindFileContext = createContext<((file: string) => FoundFile) | undefined>(undefined);

export const useFindFile = (): ((file: string) => FoundFile) =>
  useContext(FindFileContext) ?? panic("useFindFile outside a canvas");

/** Whether `vault` is on a server that cannot be reached now. */
export const isOffline = (vault: Vault): boolean => remoteOf(vault)?.online() === false;

/**
 * Calls `read` when what was read of the vault may have changed: the person
 * came back, the vault told of a change made elsewhere, or its server can be
 * reached again. Returns a function that stops it.
 */
export const onReadAgain = (
  vault: Vault,
  comingBack: ComingBack,
  read: () => Promise<void>,
): (() => void) => {
  const forget = comingBack.checkNote(read);
  let offline = isOffline(vault);
  const unsubscribe = remoteOf(vault)?.subscribe(() => {
    const was = offline;
    offline = isOffline(vault);
    if (was && !offline) void read();
  });
  return () => {
    forget();
    unsubscribe?.();
  };
};
