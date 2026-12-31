// Photos made in the browser, and what a WebP made of them holds, for the
// tests of converting images to WebP (轉成 WebP).
import { type AsyncResult, err, ok, panic } from "@kushi/core/lib/result/index.ts";
import { type ConvertError, type Converted, NotConverted } from "./webp-converter.ts";

const bytesOfDataUrl = (url: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (char) => char.charCodeAt(0));

/** An EXIF block that says how the photo is to be turned. */
const exif = (orientation: number): readonly number[] => [
  ...[0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00],
  ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01],
  ...[0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00],
  ...[0x00, 0x00, 0x00, 0x00],
];

const drawn = (width: number, height: number, type: string, isClear: boolean): string => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d") ?? panic("no canvas");
  const half = height / 2;
  // The top half red with a fine pattern, as a photo has, the bottom blue or clear.
  context.fillStyle = "rgb(220 40 40)";
  context.fillRect(0, 0, width, half);
  context.fillStyle = "rgb(200 50 50)";
  for (let at = 0; at < width * 2; at += 1) {
    context.fillRect((at * 7919) % width, (at * 104729) % half, 2, 1);
  }
  context.fillStyle = "rgb(40 40 220)";
  if (!isClear) context.fillRect(0, half, width, half);
  return canvas.toDataURL(type, 1);
};

/** A JPEG `width` by `height` as it is stored, its top half red and its bottom blue, to be turned as `orientation` says. */
export const photo = (width: number, height: number, orientation = 1): Uint8Array<ArrayBuffer> => {
  const jpeg = bytesOfDataUrl(drawn(width, height, "image/jpeg", false));
  return new Uint8Array([...jpeg.subarray(0, 2), ...exif(orientation), ...jpeg.subarray(2)]);
};

/** A PNG, its top half red and its bottom clear. */
export const clearPng = (width: number, height: number): Uint8Array<ArrayBuffer> =>
  bytesOfDataUrl(drawn(width, height, "image/png", true));

/** How large the image in `content` is, and its colour at a point, both given as a part of the whole. */
export const picture = async (content: Blob | Uint8Array<ArrayBuffer>) => {
  const bitmap = await createImageBitmap(
    content instanceof Blob ? content : new Blob([content], { type: "image/webp" }),
  );
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d") ?? panic("no canvas");
  context.drawImage(bitmap, 0, 0);
  const colourAt = (x: number, y: number): "red" | "blue" | "clear" => {
    const [red = 0, , blue = 0, alpha = 0] = context.getImageData(
      Math.floor(x * width),
      Math.floor(y * height),
      1,
      1,
    ).data;
    return alpha < 128 ? "clear" : red > blue ? "red" : "blue";
  };
  return { size: { width, height }, colourAt };
};

/** Whether `content` is a WebP by its first bytes, whatever it is called. */
export const isWebp = (content: Uint8Array | undefined): boolean =>
  content !== undefined && new TextDecoder().decode(content.subarray(8, 12)) === "WEBP";

/** A converter that makes what `make` gives of each image, or cannot. */
export const fakeWebpConverter = (
  make: (image: Blob) => Promise<Blob | undefined> | Blob | undefined,
) => ({
  isAvailable: () => true,
  convert: async (image: Blob): AsyncResult<Converted, ConvertError> => {
    const webp = await make(image);
    const size = { width: 200, height: 100 };
    return webp === undefined ? err(new NotConverted()) : ok({ webp, from: size, to: size });
  },
});
