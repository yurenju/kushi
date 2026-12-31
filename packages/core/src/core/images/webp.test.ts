import { describe, expect, test } from "vitest";
import { becomesWebp, isAnimated, isMaxEdge, sizeAsWebp, webpNameOf } from "./index.ts";

describe("how large an image is as a WebP", () => {
  test.each([
    // A photo of an iPhone, across and upright.
    [{ width: 4032, height: 3024 }, 2560, { width: 2560, height: 1920 }],
    [{ width: 3024, height: 4032 }, 2560, { width: 1920, height: 2560 }],
    [{ width: 2560, height: 100 }, 2560, { width: 2560, height: 100 }],
    [{ width: 800, height: 600 }, 2560, { width: 800, height: 600 }],
    // So thin that it would come to none.
    [{ width: 16000, height: 1 }, 320, { width: 320, height: 1 }],
    [{ width: 20000, height: 10000 }, 16383, { width: 16383, height: 8192 }],
    [{ width: 16383, height: 5 }, "original", { width: 16383, height: 5 }],
    [{ width: 5, height: 16384 }, "original", undefined],
  ] as const)("%o within %s is %o", (size, maxEdge, expected) => {
    expect(sizeAsWebp(size, maxEdge)).toEqual(expected);
  });
});

test.each([
  ["a.png", true],
  ["旅行/A.JPG", true],
  ["a.jpeg", true],
  ["a.bmp", true],
  ["a.avif", true],
  ["a.gif", false],
  ["a.svg", false],
  ["a.webp", false],
  ["a.md", false],
  [".png", false],
])("whether %s can become one: %s", (path, expected) => {
  expect(becomesWebp(path)).toBe(expected);
});

describe("whether an image moves", () => {
  const bytes = (...parts: readonly (string | number)[]) =>
    new Uint8Array(
      parts.flatMap((part) =>
        typeof part === "number" ? [0, 0, 0, part] : Array.from(part, (char) => char.charCodeAt(0)),
      ),
    );
  const PNG = "\u0089PNG\r\n\u001a\n";
  const chunk = (name: string, length: number) => [length, name, "x".repeat(length), "crc!"];

  test.each([
    ["a PNG", bytes(PNG, ...chunk("IHDR", 13), ...chunk("IDAT", 9)), false],
    [
      "an animated PNG",
      bytes(PNG, ...chunk("IHDR", 13), ...chunk("acTL", 8), ...chunk("IDAT", 9)),
      true,
    ],
    ["pixels that only spell it", bytes(PNG, ...chunk("IDAT", 9), ...chunk("acTL", 8)), false],
    ["an AVIF", bytes(24, "ftypavif", 0, "mif1", "miaf", "avis"), false],
    ["an animated AVIF", bytes(24, "ftypavis", 0, "avif", "msf1"), true],
    ["an animated AVIF, told second", bytes(24, "ftypavif", 0, "msf1", "avis"), true],
    ["a JPEG", bytes("\u00ff\u00d8\u00ff\u00e0"), false],
    ["nothing", bytes(), false],
  ])("%s", (_, content, expected) => {
    expect(isAnimated(content)).toBe(expected);
  });
});

test("only the extension of the name changes", () => {
  expect(webpNameOf("海邊.jpg")).toBe("海邊.webp");
  expect(webpNameOf("v1.2 圖.PNG")).toBe("v1.2 圖.webp");
});

test("the longer side is a whole number of pixels a WebP can have, or left as it is", () => {
  for (const it of [320, 2560, 16383, "original"]) expect(isMaxEdge(it)).toBe(true);
  for (const it of [319, 16384, 2560.5, "2560", null, undefined, Number.NaN]) {
    expect(isMaxEdge(it)).toBe(false);
  }
});
