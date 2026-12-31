import { afterEach, describe, expect, test, vi } from "vitest";
import type { MaxEdge } from "@kushi/core/core/images/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { solidPng } from "../editor/view/solid-png.ts";
import { browserWebpConverter } from "./webp-converter.ts";
import { clearPng, photo, picture } from "./webp-testing.ts";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const jpegOf = (...args: Parameters<typeof photo>) =>
  new Blob([photo(...args)], { type: "image/jpeg" });
const convert = async (image: Blob, maxEdge: MaxEdge) => {
  const converted = await browserWebpConverter().convert(image, maxEdge);
  return converted._tag === "Ok" ? converted.value : panic("not converted", converted.error);
};

describe("an image converted", () => {
  test("is a WebP scaled down to the longest side set, and smaller", async () => {
    const image = jpegOf(800, 600);
    const { webp, from, to } = await convert(image, 400);
    expect(webp.type).toBe("image/webp");
    expect(webp.size).toBeLessThan(image.size);
    expect({ from, to }).toEqual({
      from: { width: 800, height: 600 },
      to: { width: 400, height: 300 },
    });
    expect((await picture(webp)).size).toEqual(to);
  });

  test("is not scaled up", async () => {
    const { to } = await convert(jpegOf(400, 300), 2560);
    expect(to).toEqual({ width: 400, height: 300 });
  });

  test("is upright, as the photo says it is to be turned", async () => {
    // Stored lying down, its top at the right once turned.
    const { webp, from } = await convert(jpegOf(400, 300, 6), "original");
    expect(from).toEqual({ width: 300, height: 400 });
    const { size, colourAt } = await picture(webp);
    expect(size).toEqual(from);
    expect([colourAt(0.9, 0.5), colourAt(0.1, 0.5)]).toEqual(["red", "blue"]);
  });

  test("keeps what is clear", async () => {
    const png = new Blob([clearPng(200, 100)], { type: "image/png" });
    const { colourAt } = await picture((await convert(png, 2560)).webp);
    expect([colourAt(0.5, 0.2), colourAt(0.5, 0.8)]).toEqual(["red", "clear"]);
  });
});

describe("an image that cannot be", () => {
  test("is too long for a WebP, not scaled down", async () => {
    const long = new Blob([solidPng(16384, 1)], { type: "image/png" });
    const converter = browserWebpConverter();
    expect(await converter.convert(long, "original")).toMatchObject({
      error: { _tag: "ImageTooLong" },
    });
    expect(await converter.convert(long, 320)).toMatchObject({ _tag: "Ok" });
  });

  test("is none the browser can read; the next one is converted all the same", async () => {
    const converter = browserWebpConverter();
    const broken = converter.convert(new Blob(["x"], { type: "image/png" }), 2560);
    const next = converter.convert(jpegOf(40, 30), 2560);
    expect(await broken).toMatchObject({ error: { _tag: "NotConverted" } });
    expect(await next).toMatchObject({ _tag: "Ok" });
  });

  test("comes out as a PNG, as in Safari", async () => {
    const png = new Blob([solidPng(1, 1)], { type: "image/png" });
    class PngWorker extends EventTarget {
      postMessage() {
        const size = { width: 1, height: 1 };
        const data = { _tag: "Converted", webp: png, from: size, to: size };
        this.dispatchEvent(new MessageEvent("message", { data }));
      }
      terminate() {}
    }
    vi.stubGlobal("Worker", PngWorker);
    expect(await browserWebpConverter().convert(png, 2560)).toMatchObject({
      error: { _tag: "NotConverted" },
    });
  });

  test("is given up", async () => {
    const giving = new AbortController();
    const converted = browserWebpConverter().convert(jpegOf(800, 600), 2560, giving.signal);
    giving.abort();
    expect(await converted).toMatchObject({ error: { _tag: "NotConverted" } });
  });

  test("is given up while it is converted, the worker with it", async () => {
    const posted = vi.spyOn(Worker.prototype, "postMessage").mockReturnValue();
    const ended = vi.spyOn(Worker.prototype, "terminate");
    const giving = new AbortController();
    const converted = browserWebpConverter().convert(jpegOf(80, 60), 2560, giving.signal);
    await expect.poll(() => posted.mock.calls).toHaveLength(1);
    giving.abort();
    expect(await converted).toMatchObject({ error: { _tag: "NotConverted" } });
    expect(ended).toHaveBeenCalledOnce();
  });

  test("not one that is animated: only its first frame would be left", async () => {
    const png = clearPng(20, 10);
    // An `acTL` chunk after the header, which ends at byte 33.
    const chunk = [0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0];
    const animated = new Blob([png.subarray(0, 33), new Uint8Array(chunk), png.subarray(33)]);
    const converted = await browserWebpConverter().convert(animated, 2560);
    expect(converted).toMatchObject({ error: { _tag: "NotConverted" } });
  });
});

describe("whether it is available", () => {
  test("it is here", () => {
    expect(browserWebpConverter().isAvailable()).toBe(true);
  });

  test("not where the canvas gives a PNG, as in Safari", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,");
    expect(browserWebpConverter().isAvailable()).toBe(false);
  });

  test("not where the canvas gives something else than was drawn, as against fingerprinting", () => {
    const noise = new ImageData(new Uint8ClampedArray(16 * 16 * 4).fill(255), 16, 16);
    vi.spyOn(CanvasRenderingContext2D.prototype, "getImageData").mockReturnValue(noise);
    expect(browserWebpConverter().isAvailable()).toBe(false);
  });
});
