/**
 * The languages Kushi's interface comes in (介面語言), each with its name as
 * its own speakers write it. This is the only list: the check of the
 * translations, the build, and what the person may choose all go by it. A new
 * one also needs its folder in src/translations/ and, where its Chinese
 * characters are drawn unlike Taiwan's, its order of fonts in the app's
 * tokens.css (docs/agents/coding-standards.md, 介面文字).
 */
export const LANGUAGES = {
  en: "English",
  // oxlint-disable-next-line kushi/no-untranslated-text -- its own name, the same in every language.
  "zh-Hant": "繁體中文",
  // oxlint-disable-next-line kushi/no-untranslated-text -- its own name, the same in every language.
  ja: "日本語",
} as const;

export type Language = keyof typeof LANGUAGES;

/**
 * The query parameter the app says its language in when it opens one of the
 * server's pages: the name OpenID Connect gives it, so the sign-in request may
 * have it as well.
 */
export const LANGUAGE_PARAMETER = "ui_locales";

/** What the texts in the code are in; it needs no translation, and is there when one cannot be had. */
export const SOURCE_LANGUAGE = "en";

/** A language kept in translation files. */
export type TranslatedLanguage = Exclude<Language, typeof SOURCE_LANGUAGE>;

export const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && Object.hasOwn(LANGUAGES, value);

export const isTranslated = (language: Language): language is TranslatedLanguage =>
  language !== SOURCE_LANGUAGE;

/** Every language there is, in the order they are listed. */
export const languages: readonly Language[] = Object.keys(LANGUAGES).filter(isLanguage);

/**
 * The first of `preferred` (language tags, the best first) that `supported`
 * has, whatever its region or script: any Chinese gets `zh-Hant`.
 *
 * The build writes this very function into index.html and the service worker
 * (apps/web/translations-plugin.ts), which run before the app's code: it
 * must use nothing from outside itself.
 */
export const matchLanguage = <Supported extends string>(
  supported: readonly Supported[],
  preferred: readonly string[],
): Supported | undefined => {
  const primary = (tag: string) => tag.trim().toLowerCase().split("-")[0];
  for (const tag of preferred) {
    const match = supported.find((language) => primary(language) === primary(tag));
    if (match !== undefined) return match;
  }
  return undefined;
};

/** The interface's language for a person who prefers these, the best first. */
export const chooseLanguage = (preferred: readonly string[]): Language =>
  matchLanguage(languages, preferred) ?? SOURCE_LANGUAGE;

/** The languages an `Accept-Language` header asks for, the best first. */
export const acceptedLanguages = (header: string): readonly string[] =>
  header
    .split(",")
    .map((entry) => {
      const [tag = "", ...parameters] = entry.split(";").map((part) => part.trim());
      const quality = parameters.find((parameter) => parameter.startsWith("q="));
      return { tag, quality: quality === undefined ? 1 : Number(quality.slice(2)) };
    })
    .filter(({ tag, quality }) => tag !== "" && tag !== "*" && quality > 0)
    .toSorted((a, b) => b.quality - a.quality)
    .map(({ tag }) => tag);
