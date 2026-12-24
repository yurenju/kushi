/** An image of the vault as a card (卡片) or a group (群組) shows it. */
import { useEffect, useState } from "react";
import { imageMimeTypeOf } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { useVault } from "../vault/vault-context.ts";
import { type CardContent, type FoundFile, isOffline } from "./canvas-files.ts";
import { useCanvasReads } from "./canvas-reads.ts";

/** An image to draw from `url`, an object URL of its bytes. */
export type Picture = { readonly url: string | undefined; readonly content: CardContent };

const UNREAD: Picture = { url: undefined, content: "unread" };

/**
 * The image at `path`, read once `wanted`. One that could not be read is
 * read again when it may be there after all.
 */
export const usePicture = (path: FoundFile, wanted: boolean): Picture => {
  const vault = useVault();
  const reads = useCanvasReads();
  const [picture, setPicture] = useState<{ readonly path: FoundFile; readonly shown: Picture }>({
    path,
    shown: UNREAD,
  });
  useEffect(() => {
    if (!wanted || path === "missing" || path === "unknown") return undefined;
    let live = true;
    let url: string | undefined;
    const read = async () => {
      const bytes = await reads.images.read(path, () => live);
      if (!live || url !== undefined) return;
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
    const forget = reads.onRetry(() => {
      if (url === undefined) void read();
    });
    return () => {
      live = false;
      forget();
      if (url !== undefined) URL.revokeObjectURL(url);
    };
  }, [vault, reads, path, wanted]);
  if (path === "missing") return { url: undefined, content: "missing" };
  return picture.path === path ? picture.shown : UNREAD;
};
