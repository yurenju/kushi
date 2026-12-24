/** The files of the vault a canvas (白板) shows. */
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import { imageMimeTypeOf, nfc, type NotePath, type Vault } from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { type ComingBack, useComingBack } from "../vault/coming-back.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";

/**
 * How far what a card shows has come: `unread`, nothing was read for it yet,
 * as for a note, of which only the name shows; `shown`, all there is to show
 * is there; `failed`, it is not an image, or could not be read.
 */
export type CardContent = "unread" | "loading" | "shown" | "offline" | "missing" | "failed";

/** The file a canvas writes as `file`, a path from the vault's root, found as a link finds it: case aside. */
const fileAt = (files: VaultFiles, file: string): NotePath | undefined =>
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

/** An image of the vault, to draw from `url`, an object URL of its bytes. */
export type Picture = { readonly url: string | undefined; readonly content: CardContent };

const LOADING: Picture = { url: undefined, content: "loading" };

/**
 * The image at `path`, read as the card or the group showing it appears.
 * One that could not be read is read again when the person comes back.
 */
export const usePicture = (path: FoundFile): Picture => {
  const vault = useVault();
  const comingBack = useComingBack();
  const [picture, setPicture] = useState<{ readonly path: FoundFile; readonly shown: Picture }>({
    path,
    shown: LOADING,
  });
  useEffect(() => {
    if (path === "missing" || path === "unknown") return undefined;
    let live = true;
    let url: string | undefined;
    const read = async () => {
      const bytes = await vault.readBytes(path);
      if (!live) return;
      const shown = match(bytes, {
        Ok: ({ value }): Picture => {
          url = URL.createObjectURL(new Blob([value], { type: imageMimeTypeOf(path) ?? "" }));
          return { url, content: "shown" };
        },
        Err: ({ error }) =>
          match(error, {
            FileNotFound: (): Picture => ({ url: undefined, content: "missing" }),
            VaultAccessFailed: () => ({
              url: undefined,
              content: isOffline(vault) ? "offline" : "failed",
            }),
          }),
      });
      setPicture({ path, shown });
    };
    void read();
    const forget = onReadAgain(vault, comingBack, async () => {
      if (url === undefined) await read();
    });
    return () => {
      live = false;
      forget();
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [vault, comingBack, path]);
  if (path === "missing") return { url: undefined, content: "missing" };
  if (path === "unknown") return { url: undefined, content: "unread" };
  return picture.path === path ? picture.shown : LOADING;
};
