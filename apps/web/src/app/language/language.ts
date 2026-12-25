/**
 * Which language the interface is in (介面語言): the one chosen on this
 * device, kept in localStorage as the theme is, or the browser's.
 *
 * index.html settles it before the first paint, with a script the build
 * writes (scripts/translations/boot-scripts.ts).
 */
import { LANGUAGE_KEY } from "virtual:kushi-translations";
import {
  chooseLanguage,
  isLanguage,
  type Language,
  SOURCE_LANGUAGE,
} from "@kushi/core/lib/i18n/index.ts";
import { readSetting, writeSetting } from "../storage/local-settings.ts";

/** What the person chose: a language, or to follow the browser's (跟隨瀏覽器). */
export type LanguageChoice = Language | "browser";

export const languageChoice = (): LanguageChoice => {
  const stored = readSetting(LANGUAGE_KEY);
  return isLanguage(stored) ? stored : "browser";
};

/** Remembers `choice` for the next time the page loads. */
export const storeLanguageChoice = (choice: LanguageChoice): void =>
  writeSetting(LANGUAGE_KEY, choice === "browser" ? undefined : choice);

/** The language `choice` comes to in this browser. */
export const languageOf = (choice: LanguageChoice): Language =>
  choice === "browser" ? chooseLanguage(navigator.languages) : choice;

/** The language index.html has put on the page. */
export const languageOfPage = (): Language => {
  const { lang } = document.documentElement;
  return isLanguage(lang) ? lang : SOURCE_LANGUAGE;
};
