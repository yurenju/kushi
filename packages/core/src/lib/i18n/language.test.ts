import { describe, expect, test } from "vitest";
import { acceptedLanguages, chooseLanguage, isLanguage, matchLanguage } from "./index.ts";

describe("choosing the interface's language", () => {
  test.each([
    [["fr-FR", "fr"], "en"],
    [["zh-CN"], "zh-Hant"],
    [["zh-Hans-SG"], "zh-Hant"],
    [["ZH"], "zh-Hant"],
    [["ja-JP"], "ja"],
    [["en-GB", "ja"], "en"],
    [["fr", "ja", "zh-TW"], "ja"],
    [[], "en"],
    [[""], "en"],
    // Not Japanese, whatever it begins with.
    [["jam"], "en"],
  ])("for a browser in %j it is %s", (preferred, language) => {
    expect(chooseLanguage(preferred)).toBe(language);
  });

  test("goes by the list alone, so that a new language needs only to be on it", () => {
    expect(matchLanguage(["en", "fr"], ["fr-CA", "en"])).toBe("fr");
    expect(matchLanguage(["en"], ["fr"])).toBeUndefined();
  });

  test("a name every object has is no language", () => {
    expect(isLanguage("toString")).toBe(false);
    expect(isLanguage(null)).toBe(false);
    expect(isLanguage("ja")).toBe(true);
  });
});

describe("an Accept-Language header", () => {
  test("is read best first, those refused and * left out", () => {
    expect(acceptedLanguages("fr;q=0.5, ja-JP, zh-TW;q=0.9, en;q=0, *;q=0.1")).toEqual([
      "ja-JP",
      "zh-TW",
      "fr",
    ]);
  });

  test("that says nothing, or nothing that can be read, asks for none", () => {
    expect(acceptedLanguages("")).toEqual([]);
    expect(acceptedLanguages(";;q=x,,")).toEqual([]);
    expect(acceptedLanguages("ja;q=much")).toEqual([]);
  });
});
