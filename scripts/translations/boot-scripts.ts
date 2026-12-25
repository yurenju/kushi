// Two scripts the build writes, both of which run before any of the app's
// code: the one in index.html that settles the interface's language, and the
// part of the service worker that keeps translations for offline use.
import { matchLanguage, SOURCE_LANGUAGE } from "../../packages/core/src/lib/i18n/index.ts";

/** What is chosen on this device is in localStorage under this; nothing when it follows the browser. */
export const LANGUAGE_KEY = "kushi-language";

/** The cache translations are kept in, by the app and by the service worker. */
export const TRANSLATIONS_CACHE = "kushi-translations";

/** Where each language's translations are served from; null for the one that needs none. */
export type TranslationFiles = Readonly<Record<string, string | null>>;

/**
 * Settles the language before anything is drawn, as the theme's script does,
 * and asks for its translations at once, so that they arrive while the app's
 * code does. apps/web/src/app/language/ takes both from here.
 */
export const languageScript = (files: TranslationFiles): string => `
{
  const files = ${JSON.stringify(files)};
  const matchLanguage = ${matchLanguage.toString()};
  let language;
  try {
    language = localStorage.getItem("${LANGUAGE_KEY}");
  } catch {}
  if (!Object.hasOwn(files, language)) {
    language = matchLanguage(Object.keys(files), navigator.languages) ?? "${SOURCE_LANGUAGE}";
  }
  document.documentElement.lang = language;
  const file = files[language];
  if (file !== null) {
    const read = async () => {
      let kept;
      try {
        kept = await caches.match(file);
      } catch {}
      return kept ?? fetch(file);
    };
    const response = read();
    response.catch(() => {});
    globalThis.kushiTranslations = { file, response };
  }
}
`;

/**
 * What the service worker does besides precaching the app: before a new
 * version may take over, it has that version's translations for each language
 * kept from the last one, and for the browser's own, so that the app opens
 * offline in the same language as before. A version whose translations cannot
 * be had is not installed; the browser tries again later. Those of the
 * version before go once it has taken over.
 */
export const serviceWorkerScript = (files: TranslationFiles): string => `
const files = ${JSON.stringify(files)};
const matchLanguage = ${matchLanguage.toString()};
const pathOf = (request) => new URL(request.url).pathname;

const keepTranslations = async (signal) => {
  const cache = await caches.open("${TRANSLATIONS_CACHE}");
  // /translations/<language>/<hash>.json
  const kept = (await cache.keys()).map((request) => pathOf(request).split("/")[2]);
  const browsers = matchLanguage(Object.keys(files), navigator.languages);
  for (const language of new Set([...kept, browsers])) {
    const file = files[language];
    if (typeof file !== "string" || (await cache.match(file)) !== undefined) continue;
    const response = await fetch(file, { cache: "no-cache", signal });
    // A file that is not there comes as the app's page.
    const isJson = (response.headers.get("content-type") ?? "").includes("json");
    if (!response.ok || !isJson) throw new Error(file + " is not there");
    await cache.put(file, response);
  }
};

// A language chosen while this version waited is not kept for it yet. The app
// waits for this, so not for long.
const takeOver = async () => {
  await keepTranslations(AbortSignal.timeout(3000)).catch(() => {});
  const cache = await caches.open("${TRANSLATIONS_CACHE}");
  const current = Object.values(files);
  for (const request of await cache.keys()) {
    if (!current.includes(pathOf(request))) await cache.delete(request);
  }
};

self.addEventListener("install", (event) => event.waitUntil(keepTranslations()));
self.addEventListener("activate", (event) => event.waitUntil(takeOver()));
`;
