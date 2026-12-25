/** An image of the vault as a card (卡片) or a group (群組) shows it. */
import { useEffect, useState } from "react";
import type { Size } from "@kushi/core/core/canvas/index.ts";
import { imageMimeTypeOf } from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, fromPromise, match } from "@kushi/core/lib/result/index.ts";
import { isOffline } from "../../adapters/remote-vault.ts";
import { useVault } from "../vault/vault-context.ts";
import { type CardContent, type FoundFile } from "./canvas-files.ts";
import { useCanvasReads, useVersionOf } from "./canvas-reads.ts";

/** An image to draw from `url`, an object URL of its bytes. */
export type Picture = { readonly url: string | undefined; readonly content: CardContent };

/** The browser could not decode the bytes as an image. */
class ImageDecodeFailed {
  readonly _tag = "ImageDecodeFailed";
  constructor(readonly cause: unknown) {}
}

const decoded = (url: string): AsyncResult<HTMLImageElement, ImageDecodeFailed> => {
  const image = new Image();
  image.src = url;
  return fromPromise(
    async () => {
      await image.decode();
      return image;
    },
    (cause) => new ImageDecodeFailed(cause),
  );
};

/** How many pixels the image `bytes` is of `type` has, as it is drawn; undefined when the browser cannot tell. */
export const pixelsOf = async (bytes: BlobPart, type: string): Promise<Size | undefined> => {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const image = await decoded(url);
  URL.revokeObjectURL(url);
  return image._tag === "Ok"
    ? { width: image.value.naturalWidth, height: image.value.naturalHeight }
    : undefined;
};

/**
 * The image at `path`, read once `wanted`, and again when its file has
 * another version: until that one can be drawn, the one before stays. One
 * that could not be read is read again when it may be there after all.
 */
export const usePicture = (path: FoundFile, wanted: boolean): Picture => {
  const vault = useVault();
  const reads = useCanvasReads();
  const file = path === "missing" || path === "unknown" ? undefined : path;
  const version = useVersionOf(file);
  const [picture, setPicture] = useState<{ readonly path: FoundFile; readonly shown: Picture }>();
  /** The object URLs given to `setPicture` and not let go of yet. */
  const [urls] = useState(() => new Set<string>());

  useEffect(() => {
    if (!wanted || file === undefined) return undefined;
    let live = true;
    let done = false;
    const show = (shown: Picture) => setPicture({ path: file, shown });
    const read = async () => {
      const bytes = await reads.images.read(file, version, () => live);
      if (!live || done) return;
      if (bytes._tag === "Err") {
        const without: Picture = match(bytes.error, {
          FileNotFound: (): Picture => ({ url: undefined, content: "missing" }),
          VaultAccessFailed: (): Picture => ({
            url: undefined,
            content: isOffline(vault) ? "offline" : "failed",
          }),
        });
        // One drawn before stays while it only cannot be read again.
        setPicture((last) =>
          last?.path === file && last.shown.url !== undefined && without.content !== "missing"
            ? last
            : { path: file, shown: without },
        );
        return;
      }
      done = true;
      const url = URL.createObjectURL(
        new Blob([bytes.value], { type: imageMimeTypeOf(file) ?? "" }),
      );
      const image = await decoded(url);
      if (!live) {
        URL.revokeObjectURL(url);
        return;
      }
      match(image, {
        Ok: () => {
          urls.add(url);
          show({ url, content: "shown" });
        },
        Err: ({ error }) =>
          match(error, {
            ImageDecodeFailed: () => {
              URL.revokeObjectURL(url);
              show({ url: undefined, content: "failed" });
            },
          }),
      });
    };
    void read();
    const forget = reads.onRetry(() => {
      if (!done) void read();
    });
    return () => {
      live = false;
      forget();
    };
  }, [vault, reads, file, version, wanted, urls]);

  const shown = picture?.path === path ? picture.shown : undefined;
  const url = shown?.url;
  useEffect(() => {
    if (url === undefined) return undefined;
    // Replaced on screen by another, or gone from it.
    return () => {
      urls.delete(url);
      URL.revokeObjectURL(url);
    };
  }, [url, urls]);
  // One that came as this went is on no screen.
  useEffect(
    () => () => {
      for (const each of urls) URL.revokeObjectURL(each);
      urls.clear();
    },
    [urls],
  );

  if (path === "missing") return { url: undefined, content: "missing" };
  return shown ?? { url: undefined, content: wanted && file !== undefined ? "loading" : "unread" };
};
