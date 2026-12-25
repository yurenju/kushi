import { translationFiles } from "virtual:kushi-translations";
import { isTexts, type Language, type Loaded } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { setInterface } from "./index.ts";

const loaded = new Map<Language, Promise<Loaded>>();

const load = async (language: Language): Promise<Loaded> => {
  const file = translationFiles[language];
  if (file === null) return { language, texts: {} };
  const texts: unknown = await (await fetch(file)).json();
  return isTexts(texts) ? { language, texts } : panic(`no translations in ${file}`);
};

/**
 * Has the interface be in `language` for the rest of the test, for what is
 * rendered after it: tests start in Traditional Chinese (src/test-language.ts).
 */
export const showIn = async (language: Language): Promise<void> => {
  const loading = loaded.get(language) ?? load(language);
  loaded.set(language, loading);
  setInterface(await loading);
};
