import type { Loaded } from "@kushi/core/lib/i18n/index.ts";
import { SOURCE_LANGUAGE } from "@kushi/core/lib/i18n/index.ts";
import { languageOfPage } from "./language.ts";
import { downloadTranslations } from "./translations.ts";

/** How long the app waits for its translations before it starts in English: a blank page is worse. */
const WAIT_MS = 5000;

const after = (ms: number): Promise<undefined> =>
  new Promise((resolve) => setTimeout(() => resolve(undefined), ms));

/**
 * What the app starts in: the language index.html has put on the page, or
 * English when its translations cannot be had, or not in time. They are kept
 * once they come, even late, so the next start has them.
 */
export const startLanguage = async (waitMs = WAIT_MS): Promise<Loaded> => {
  const language = languageOfPage();
  const downloading = downloadTranslations(language, globalThis.kushiTranslations).then(
    (downloaded) => {
      if (downloaded._tag === "Err") return undefined;
      void downloaded.value.keep();
      return downloaded.value.texts;
    },
  );
  const texts = await Promise.race([downloading, after(waitMs)]);
  return texts === undefined ? { language: SOURCE_LANGUAGE, texts: {} } : { language, texts };
};
