// The worker that converts an image to WebP (轉成 WebP) for webp-converter.ts,
// off the main thread: a photo takes a second or two, and typing goes on.
import {
  isAnimated,
  type MaxEdge,
  type PixelSize,
  sizeAsWebp,
} from "@kushi/core/core/images/index.ts";
import { fromPromise } from "@kushi/core/lib/result/index.ts";

export type WebpRequest = { readonly image: Blob; readonly maxEdge: MaxEdge };
export type WebpAnswer =
  /** `webp` is of another type where the browser cannot write WebP. */
  | {
      readonly _tag: "Converted";
      readonly webp: Blob;
      readonly from: PixelSize;
      readonly to: PixelSize;
    }
  | { readonly _tag: "TooLong" }
  | { readonly _tag: "Failed" };

/** Lossy: photos kept as they are would come to two or three times what they were. */
const QUALITY = 0.8;

/** Where an image says whether it moves is within its first bytes. */
const HEAD = 1_000_000;

const convert = async ({ image, maxEdge }: WebpRequest): Promise<WebpAnswer> => {
  if (isAnimated(new Uint8Array(await image.slice(0, HEAD).arrayBuffer()))) {
    return { _tag: "Failed" };
  }
  // Upright, as the photo's orientation says.
  const bitmap = await createImageBitmap(image, { imageOrientation: "from-image" });
  const from = { width: bitmap.width, height: bitmap.height };
  const to = sizeAsWebp(from, maxEdge);
  if (to === undefined) return { _tag: "TooLong" };
  const context = new OffscreenCanvas(to.width, to.height).getContext("2d");
  if (context === null) return { _tag: "Failed" };
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, to.width, to.height);
  bitmap.close();
  const webp = await context.canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
  return { _tag: "Converted", webp, from, to };
};

self.addEventListener("message", ({ data }: MessageEvent<WebpRequest>) => {
  void fromPromise(
    () => convert(data),
    () => undefined,
  ).then((made) => {
    const answer: WebpAnswer = made._tag === "Ok" ? made.value : { _tag: "Failed" };
    self.postMessage(answer);
  });
});
