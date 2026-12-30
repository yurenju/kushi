import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { encodeUtf8 } from "../../lib/utf8/index.ts";
import { matchKey } from "./match-key.ts";
import { splitExtension } from "./note-path.ts";
import { nextFreeName, pastedImageName, portableName } from "./portable-name.ts";

const FAMILY = "👨\u{200D}👩\u{200D}👧";
const HEART = "❤\u{FE0F}\u{200D}🔥";
const WAVING = "🙋🏽\u{200D}♀\u{FE0F}";
const ENGLAND = "🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";

describe("portableName", () => {
  test.each([
    ["a:b?.png", "a-b-.png"],
    ['\\/:*?"<>|.png', "---------.png"],
    ["#^[]%&.png", "------.png"],
    ["a\tb\u{200B}c\u{202E}.png", "a-b-c-.png"],
    ["  貓 咪 . .png", "貓 咪.png"],
    ["a.png. ", "a.png"],
    ["CON.png", "CON_.png"],
    ["con.png", "con_.png"],
    ["Lpt9.tar.png", "Lpt9_.tar.png"],
    ["COM0.png", "COM0.png"],
    ["console.png", "console.png"],
    ["Screenshot 2026-12-30 at 2.15.03\u{202F}PM.png", "Screenshot 2026-12-30 at 2.15.03 PM.png"],
    ["全\u{3000}形\u{A0}空.png", "全 形 空.png"],
    ["e\u{301}.png", "é.png"],
    ["...png", "image.png"],
    [" .png", "image.png"],
    [".photo.png", "photo.png"],
    ["", "image"],
    [" . ", "image"],
    ["中文、日本語 😀.JPG", "中文、日本語 😀.JPG"],
    [`${FAMILY}${HEART}${WAVING}${ENGLAND}.png`, `${FAMILY}${HEART}${WAVING}${ENGLAND}.png`],
    ["a\u{200D}b\u{E0067}.png", "a-b-.png"],
  ])("%j is stored as %j", (name, stored) => {
    expect(portableName(name)).toBe(stored);
  });

  test("a long name keeps its extension and at most 200 bytes before it, no character cut", () => {
    expect(portableName(`${"貓".repeat(100)}.png`)).toBe(`${"貓".repeat(66)}.png`);
    // 25 bytes in one emoji of several.
    const [stem] = splitExtension(portableName(`${"a".repeat(190)}${FAMILY}.png`));
    expect(stem).toBe("a".repeat(190));
  });

  test("whatever the name, it can be stored on all three systems, and is stored as itself then", () => {
    const piece = fc.oneof(
      fc.string({ unit: "binary" }),
      fc.constantFrom(
        "CON",
        "com1",
        "NUL",
        ".",
        " ",
        "\u{202F}",
        "\u{200D}",
        FAMILY,
        HEART,
        "\u{301}",
        "e",
        "\\",
        "#",
      ),
    );
    const names = fc.oneof(
      fc.array(piece, { maxLength: 8 }),
      fc.array(piece, { minLength: 40, maxLength: 120 }),
    );
    fc.assert(
      fc.property(names, fc.constantFrom(".png", ".JPG", ""), (pieces, extension) => {
        const name = portableName(pieces.join("") + extension);
        expect(portableName(name)).toBe(name);
        expect(name).not.toBe("");
        // oxlint-disable-next-line no-control-regex -- These are what no name may have.
        expect(name).not.toMatch(/[\\/:*?"<>|#^[\]%&\u{0}-\u{1F}\u{7F}-\u{9F}]/u);
        expect(name).not.toMatch(/^[ .]|[ .]$/u);
        expect(name).not.toMatch(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu);
        expect(name).toBe(name.normalize("NFC"));
        const stem = extension === "" ? "" : splitExtension(name)[0];
        expect(encodeUtf8(stem).byteLength).toBeLessThanOrEqual(200);
      }),
    );
  });
});

describe("nextFreeName", () => {
  const free = (name: string, ...taken: readonly string[]) => {
    const keys = new Set(taken.map(matchKey));
    return nextFreeName(name, (one) => keys.has(matchKey(one)));
  };
  test("is the name itself, or with the first number no other has", () => {
    expect(free("貓.png")).toBe("貓.png");
    expect(free("貓.png", "貓.png")).toBe("貓 2.png");
    expect(free("Cat.png", "cat.PNG", "CAT 2.png")).toBe("Cat 3.png");
  });
  test("a long one makes room for the number", () => {
    const name = `${"a".repeat(200)}.png`;
    expect(free(name, name)).toBe(`${"a".repeat(198)} 2.png`);
  });
});

test("a pasted image is named by the time on this device", () => {
  expect(pastedImageName(new Date(2026, 0, 2, 3, 4, 5), "png")).toBe(
    "Pasted image 20260102030405.png",
  );
});
