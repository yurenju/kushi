/** Converts images to WebP (轉成 WebP) with what the browser has built in. */
import { type MaxEdge, type PixelSize } from "@kushi/core/core/images/index.ts";
import { type AsyncResult, err, ok, tryCatch } from "@kushi/core/lib/result/index.ts";
import type { WebpAnswer, WebpRequest } from "./webp-worker.ts";

/** The image, scaled down no further, has more pixels on a side than a WebP can. */
export class ImageTooLong {
  readonly _tag = "ImageTooLong";
}

/** The browser cannot read the image, or not write it as a WebP, or it is animated. */
export class NotConverted {
  readonly _tag = "NotConverted";
}

export type ConvertError = ImageTooLong | NotConverted;

export type Converted = {
  readonly webp: Blob;
  /** How large it was, upright. */
  readonly from: PixelSize;
  readonly to: PixelSize;
};

export type WebpConverter = {
  /** Whether this browser can write a WebP at all; Safari cannot. */
  readonly isAvailable: () => boolean;
  /**
   * `image` as a WebP, its longer side `maxEdge` pixels at most, upright as
   * its orientation says. One image at a time, off the main thread. Given
   * up through `signal`, it is `NotConverted`.
   */
  readonly convert: (
    image: Blob,
    maxEdge: MaxEdge,
    signal?: AbortSignal,
  ) => AsyncResult<Converted, ConvertError>;
};

const PROBE_SIDE = 16;
const PROBE_COLOUR = [200, 100, 50] as const;

/**
 * Whether a canvas gives a WebP, and what was drawn on it: a browser that
 * hides what canvases hold from being used to tell people apart gives
 * something else, which would be stored in place of the picture.
 */
const probe = (): boolean => {
  const canvas = document.createElement("canvas");
  canvas.width = PROBE_SIDE;
  canvas.height = PROBE_SIDE;
  const context = canvas.getContext("2d");
  if (context === null) return false;
  context.fillStyle = `rgb(${PROBE_COLOUR.join(" ")})`;
  context.fillRect(0, 0, PROBE_SIDE, PROBE_SIDE);
  const read = tryCatch(
    () => ({
      type: canvas.toDataURL("image/webp"),
      pixels: context.getImageData(0, 0, PROBE_SIDE, PROBE_SIDE).data,
    }),
    () => undefined,
  );
  if (read._tag === "Err") return false;
  const { type, pixels } = read.value;
  return (
    type.startsWith("data:image/webp") &&
    // A little off is a colour profile's, or noise nobody sees.
    pixels.every((value, index) => Math.abs(value - (PROBE_COLOUR[index % 4] ?? 255)) < 8)
  );
};

/** A worker the browser stopped may say nothing: the images after it, and what waits for them, must not wait for ever. */
const TAKES_AT_MOST = 60_000;

const convertInWorker = (request: WebpRequest, signal: AbortSignal | undefined) =>
  new Promise<Awaited<AsyncResult<Converted, ConvertError>>>((resolve) => {
    if (signal?.aborted === true) {
      resolve(err(new NotConverted()));
      return;
    }
    // One for each image: what a large photo took is given back as it ends.
    const worker = new Worker(new URL("./webp-worker.ts", import.meta.url), { type: "module" });
    const end = (converted: Awaited<AsyncResult<Converted, ConvertError>>) => {
      worker.terminate();
      clearTimeout(tooLong);
      signal?.removeEventListener("abort", giveUp);
      resolve(converted);
    };
    const giveUp = () => end(err(new NotConverted()));
    const tooLong = setTimeout(giveUp, TAKES_AT_MOST);
    signal?.addEventListener("abort", giveUp);
    worker.addEventListener("message", ({ data }: MessageEvent<WebpAnswer>) => {
      if (data._tag === "TooLong") end(err(new ImageTooLong()));
      // Safari's canvas gives a PNG instead, and says nothing.
      else if (data._tag === "Failed" || data.webp.type !== "image/webp") giveUp();
      else end(ok({ webp: data.webp, from: data.from, to: data.to }));
    });
    // Its script did not load, or there was no memory for the image.
    worker.addEventListener("error", giveUp);
    worker.addEventListener("messageerror", giveUp);
    worker.postMessage(request);
  });

export const browserWebpConverter = (): WebpConverter => {
  let available: boolean | undefined;
  /** The images asked for before. */
  let before: Promise<unknown> = Promise.resolve();
  return {
    isAvailable: () => (available ??= probe()),
    convert: (image, maxEdge, signal) => {
      const converted = before.then(() => convertInWorker({ image, maxEdge }, signal));
      before = converted;
      return converted;
    },
  };
};
