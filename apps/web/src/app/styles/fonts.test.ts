import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { afterEach, describe, expect, test } from "vitest";
import { drawnFonts, fontsLoaded, inChromium } from "../../editor/view/testing.ts";
import { showIn } from "../../lib/i18n/testing.ts";
import "./tokens.css";
import "./fonts.css";

const GENERIC = new Set(["sans-serif", "serif", "monospace"]);

/** The named families in a font-family token, generic fallbacks left out. */
const familiesOf = (token: string): string[] =>
  getComputedStyle(document.documentElement)
    .getPropertyValue(token)
    .split(",")
    .map((family) => family.trim().replaceAll('"', ""))
    .filter((family) => family !== "" && !GENERIC.has(family));

/**
 * Each style `family` offers `weight` in, such as "normal". A variable face
 * covers a range ("100 900"), a static one a single weight.
 */
const stylesAt = (family: string, weight: number): Set<string> => {
  const styles = new Set<string>();
  for (const face of document.fonts) {
    if (face.family.replaceAll('"', "") !== family) continue;
    const [low = Number.NaN, high = low] = face.weight.split(" ").map(Number);
    if (low <= weight && weight <= high) styles.add(face.style);
  }
  return styles;
};

// Note body 350, note headings and bold 700; the interface 400 and 600.
const WEIGHTS = [350, 400, 600, 700];

test.each(["--font-sans", "--font-serif", "--font-mono"])(
  "every family in %s ships with the app, upright, in each weight the app uses",
  (token) => {
    // An emoji looks the same in every weight.
    const families = familiesOf(token).filter((family) => family !== "Twemoji");
    expect(families.length).toBeGreaterThan(0);
    for (const family of families) {
      for (const weight of WEIGHTS) {
        expect({ family, weight, styles: [...stylesAt(family, weight)].toSorted() }).toEqual({
          family,
          weight,
          styles: ["normal"],
        });
      }
    }
  },
);

// *em* is a dotted underline, never italic (see design-system.md), so no
// italic face is downloaded, and no kai face either.
test("the app ships no italic face and no kai face", () => {
  const faces = [...document.fonts].map((face) => ({
    family: face.family.replaceAll('"', ""),
    style: face.style,
  }));
  expect(faces.filter(({ style }) => style !== "normal")).toEqual([]);
  expect(faces.filter(({ family }) => family.startsWith("LXGW"))).toEqual([]);
});

test("the tokens name no kai family", () => {
  expect(familiesOf("--font-kai")).toEqual([]);
});

const TRADITIONAL_FIRST = ["TC", "SC", "JP"];

test.each<[Language, readonly string[]]>([
  ["zh-Hant", TRADITIONAL_FIRST],
  ["en", TRADITIONAL_FIRST],
  ["ja", ["JP", "TC", "SC"]],
])("in %s, a character is looked for in %j, in every token", async (language, regions) => {
  await showIn(language);
  const cjk = (token: string) => familiesOf(token).filter((family) => family.startsWith("Noto"));
  const sans = regions.map((region) => `Noto Sans ${region} Variable`);
  expect(cjk("--font-sans")).toEqual(sans);
  expect(cjk("--font-ui")).toEqual(sans);
  expect(cjk("--font-mono")).toEqual(sans);
  expect(cjk("--font-serif")).toEqual(regions.map((region) => `Noto Serif ${region} Variable`));
});

test("only an interface in English has English punctuation", async () => {
  expect(familiesOf("--font-ui")[0]).toBe("Kushi CJK Punct Sans");
  await showIn("ja");
  expect(familiesOf("--font-ui")[0]).toBe("Kushi CJK Punct Sans");
  await showIn("en");
  expect(familiesOf("--font-ui")[0]).toBe("Inter Variable");
  // A note is in any language.
  expect(familiesOf("--font-sans")[0]).toBe("Kushi CJK Punct Sans");
});

// — ‘ ’ “ ” …, shared by Chinese and English, drawn with the Chinese face.
const SHARED_PUNCTUATION = "U+2014, U+2018-2019, U+201C-201D, U+2026";

test.each([
  ["--font-sans", "Kushi CJK Punct Sans"],
  ["--font-serif", "Kushi CJK Punct Serif"],
])(
  "%s starts with %s, a Chinese face for the punctuation Chinese shares with English",
  (token, alias) => {
    expect(familiesOf(token)[0]).toBe(alias);
    const faces = [...document.fonts].filter((face) => face.family.replaceAll('"', "") === alias);
    expect(faces.map((face) => face.unicodeRange)).toEqual([SHARED_PUNCTUATION]);
  },
);

test("font-mono keeps its own punctuation, so code stays monospaced", () => {
  expect(familiesOf("--font-mono")[0]).toBe("JetBrains Mono Variable");
});

describe("emoji", () => {
  let line: HTMLElement | undefined;
  afterEach(() => line?.remove());

  /** Puts `text` on the page in the font of `token`, and waits for its fonts. */
  const write = async (text: string, token = "--font-sans"): Promise<HTMLElement> => {
    line?.remove();
    line = document.createElement("p");
    line.style.font = `16px/27px var(${token})`;
    line.textContent = text;
    document.body.append(line);
    await fontsLoaded();
    return line;
  };

  // First of these: a font another test asked for stays loaded.
  test("text without emoji downloads no font for them", async () => {
    await write("寫字 writing 0123 #tag * → © ™ ▶ ㊙");
    const forEmoji = [...document.fonts].filter(({ family }) =>
      /Twemoji|Kushi (Emoji|Symbols)/.test(family),
    );
    expect(forEmoji.length).toBeGreaterThan(0);
    expect(forEmoji.filter(({ status }) => status !== "unloaded")).toEqual([]);
  });

  // With this, what the tests below see in one language holds in the others.
  test.each<Language>(["zh-Hant", "ja", "en"])(
    "in %s, every token has the emoji fonts around the Chinese and Japanese ones",
    async (language) => {
      await showIn(language);
      for (const token of ["--font-sans", "--font-serif", "--font-mono", "--font-ui"]) {
        const families = familiesOf(token).map((family) =>
          family.startsWith("Noto") ? "Noto" : family,
        );
        expect({ token, families: families.slice(-6) }).toEqual({
          token,
          families: ["Kushi Emoji", "Noto", "Noto", "Noto", "Kushi Symbols", "Twemoji"],
        });
      }
    },
  );

  /** What draws each of `characters`, those drawn as `expected` left out. */
  const drawnOtherwise = async (
    characters: readonly string[],
    expected: (fonts: readonly string[]) => boolean,
    token?: string,
  ) => {
    const others: Record<string, readonly string[]> = {};
    for (const character of characters) {
      await write(character, token);
      const fonts = await drawnFonts(`//p[text()="${character}"]/text()`);
      if (!expected(fonts)) others[character] = fonts;
    }
    return others;
  };

  const byTwemoji = (fonts: readonly string[]) => fonts.join() === "Twemoji";
  const byTextFont = (fonts: readonly string[]) =>
    fonts.every((font) => font !== "Twemoji" && !font.endsWith("(system)"));

  // None of these has U+FE0F, which asks for the emoji. The Chinese fonts have
  // some of the symbols, such as ☎, and not others, such as ✈.
  const EMOJI = "📝 🗂 🛠 💡 ✅ 🫩 ☀ ☁ ☂ ☃ ☎ ☝ ☯ ♥ ♨ ♻ ⚠ ⚽ ✂ ✈ ✉ ❤ 🅰 🆗 🈚".split(" ");

  test.runIf(inChromium).each<[Language, string]>([
    ["zh-Hant", "--font-sans"],
    ["zh-Hant", "--font-serif"],
    ["zh-Hant", "--font-mono"],
    ["ja", "--font-sans"],
    ["en", "--font-ui"],
  ])("in %s, %s draws every emoji with Twemoji", async (language, token) => {
    await showIn(language);
    expect(await drawnOtherwise(EMOJI, byTwemoji, token)).toEqual({});
  });

  test.runIf(inChromium)("a sequence is one emoji of Twemoji", async () => {
    const sequences = [
      "⚠️",
      "☀️",
      "✔️",
      "↔️",
      "1️⃣",
      "👍🏽",
      "☝🏽",
      "🇹🇼",
      "👩‍👩‍👧",
      "🏃‍♂️",
      "🤷🏽‍♀️",
      "❤️‍🔥",
      "🏳️‍🌈",
      "🧑‍⚕️",
    ];
    expect(await drawnOtherwise(sequences, byTwemoji)).toEqual({});
  });

  test.runIf(inChromium).each(["--font-sans", "--font-serif", "--font-mono"])(
    "%s draws digits and the symbols text uses with a text font",
    async (token) => {
      const symbols =
        "0 1 2 3 4 5 6 7 8 9 # * → ↔ ↩ ↪ ♾ ➡ ⬅ © ® ™ ▶ ◀ ◻ ◼ ㊗ ㊙ ♀ ♂ ♠ ♣ ♟ ✔ ✖ ✳ ✴ ❇".split(" ");
      expect(await drawnOtherwise(symbols, byTextFont, token)).toEqual({});
    },
  );

  test("a line is no taller with an emoji in it", async () => {
    expect((await write("寫字")).getBoundingClientRect().height).toBe(27);
    expect((await write("寫字 📝 ☀ ✔")).getBoundingClientRect().height).toBe(27);
  });
});
