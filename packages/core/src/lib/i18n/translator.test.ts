import { describe, expect, test } from "vitest";
import { createTranslator, defineMessages, type Loaded, type Message } from "./index.ts";

const messages = defineMessages("testing", {
  title: { about: "Heading", en: "Settings" },
  greeting: { about: "{name} is a person", en: "Hello {name}, meet {other}" },
  unsent: {
    about: "{count} is how many changes, {vault} the vault",
    en: { one: "{count} change in {vault}", other: "{count} changes in {vault}" },
  },
  help: { about: "{path} is a file", en: "Read {path} or <link>ask {name}</link>." },
  untranslated: {
    about: "Not in the test's Japanese",
    en: { one: "{count} day", other: "{count} days" },
  },
});

const english: Loaded = { language: "en", texts: {} };
const japanese: Loaded = {
  language: "ja",
  texts: {
    testing: {
      title: "設定",
      greeting: "{other}さん、{name}さんです",
      unsent: { other: "{vault}に{count}件の変更" },
      help: "<link>{name}に聞く</link>か、{path}を読む。",
    },
  },
};
const en = createTranslator(() => english);
const ja = createTranslator(() => japanese);
const zh = createTranslator(() => ({ language: "zh-Hant", texts: {} }));

describe("a translator", () => {
  test("writes a message in its language", () => {
    expect(en(messages.title)).toBe("Settings");
    expect(ja(messages.title)).toBe("設定");
  });

  test("puts the variables where the translation has them, and reads none of them again", () => {
    expect(en(messages.greeting, { name: "{other}", other: "$&" })).toBe("Hello {other}, meet $&");
    expect(ja(messages.greeting, { name: "A", other: "B" })).toBe("Bさん、Aさんです");
  });

  test("chooses the plural form the language has for the count", () => {
    expect(en(messages.unsent, { count: 1, vault: "x" })).toBe("1 change in x");
    expect(en(messages.unsent, { count: 0, vault: "x" })).toBe("0 changes in x");
    expect(ja(messages.unsent, { count: 1, vault: "x" })).toBe("xに1件の変更");
  });

  test("writes numbers as the language does", () => {
    expect(en(messages.unsent, { count: 12_345, vault: 2026 })).toBe("12,345 changes in 2,026");
    expect(en.number(0.5, { style: "percent" })).toBe("50%");
  });

  test("falls back to English, its plural forms too, where there is no translation", () => {
    expect(ja(messages.untranslated, { count: 1 })).toBe("1 day");
  });

  test("puts elements where the translation has them, one inside another", () => {
    type Html = { readonly html: string };
    const join = (pieces: readonly (string | Html)[]): Html => ({
      html: pieces
        .map((piece) => (typeof piece === "string" ? piece.replaceAll("<", "&lt;") : piece.html))
        .join(""),
    });
    const values = {
      path: { html: "<code>a.md</code>" },
      name: "<Mei>",
      link: ({ html }: Html) => ({ html: `<a>${html}</a>` }),
    };
    expect(en.compose(join, messages.help, values)).toEqual({
      html: "Read <code>a.md</code> or <a>ask &lt;Mei></a>.",
    });
    expect(ja.compose(join, messages.help, values)).toEqual({
      html: "<a>&lt;Mei>に聞く</a>か、<code>a.md</code>を読む。",
    });
  });

  test("writes dates and lists, and sorts, as the language does", () => {
    const day = new Date(Date.UTC(2026, 11, 25));
    const options = { dateStyle: "medium", timeZone: "UTC" } as const;
    expect(en.date(day, options)).toBe("Dec 25, 2026");
    expect(ja.date(day, options)).toBe("2026/12/25");
    expect(en.list(["a", "b", "c"])).toBe("a, b, and c");
    expect(ja.list(["a", "b", "c"])).toBe("a、b、c");
    expect(zh.list(["2 篇筆記", "1 個檔案", "3 個任務"])).toBe("2 篇筆記、1 個檔案和 3 個任務");
    expect(zh.list(["筆記", "任務"])).toBe("筆記和任務");
    expect(["10", "9"].toSorted(ja.collator({ numeric: true }).compare)).toEqual(["9", "10"]);
  });

  test("two translators write in two languages at once", () => {
    expect([en, ja, en].map((t) => t(messages.title))).toEqual(["Settings", "設定", "Settings"]);
  });
});

describe("the types", () => {
  test("refuse a wrong name, and missing, unknown or wrong variables", () => {
    const refused = () => {
      // @ts-expect-error -- no message has this name
      const name: keyof typeof messages = "tilte";
      // @ts-expect-error -- its variables are missing
      en(messages.greeting);
      // @ts-expect-error -- one is missing
      en(messages.greeting, { name: "a" });
      // @ts-expect-error -- one is unknown
      en(messages.greeting, { name: "a", other: "b", third: "c" });
      // @ts-expect-error -- a message without variables takes none
      en(messages.title, { name: "a" });
      // @ts-expect-error -- the count is a number
      en(messages.unsent, { count: "1", vault: "x" });
      // @ts-expect-error -- its element would be lost
      en(messages.help, { path: "a", name: "b" });
      // @ts-expect-error -- its element is missing
      en.compose(String, messages.help, { path: "a", name: "b" });
      // @ts-expect-error -- a plain message takes nothing, this one does
      const label: Message = messages.greeting;
      return [name, label];
    };
    expect(refused).toBeTypeOf("function");
  });

  test("let a message that takes nothing be kept, or chosen, before it is written", () => {
    const label: Message = messages.title;
    expect(en(label)).toBe("Settings");
    const either: Message<"name" | "other"> = messages.greeting;
    expect(en(either, { name: "a", other: "b" })).toBe("Hello a, meet b");
  });
});
