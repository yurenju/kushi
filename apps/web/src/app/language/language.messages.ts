import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Choosing the interface's language (介面語言), on the settings page. */
export const languageMessages = defineMessages("language", {
  name: {
    about: "Name of a setting on the settings page, among those of this device",
    en: "Language",
  },
  followBrowser: {
    about: "A choice of the setting Language: whatever language the browser prefers",
    en: "Follow the browser",
  },
  followBrowserAbout: {
    about:
      "Under that choice. {language} is the language it comes to now, in its own words (Français)",
    en: "Now {language}.",
  },
  question: {
    about: "Title of the dialog that chooses the language",
    en: "Which language should Kushi use?",
  },
  apply: {
    about: "Button of the dialog: downloads the language if needed and loads the app again in it",
    en: "Apply",
  },
  downloading: { about: "The same button while it downloads", en: "Downloading…" },
  importing: {
    about: "Under the setting’s name while files are being imported; it cannot be changed then",
    en: "You can change the language once the import is done.",
  },
  unreachable: {
    about: "Warning in the dialog. {language} is the one chosen, in its own words (Français)",
    en: "Couldn’t download {language}. This device is offline or can’t reach the server. The language hasn’t changed. Try again once connected.",
  },
  gone: {
    about:
      "Warning in the dialog: the server has only a newer version’s. {language} is the one chosen, in its own words (Français)",
    en: "This version of Kushi can no longer download {language}. The language hasn’t changed. Reload the page to update Kushi, then try again.",
  },
  notSaved: {
    about: "Warning in the dialog: the page cannot load again while something typed is not written",
    en: "Some changes haven’t been saved, so the language hasn’t changed. Try again once they are saved.",
  },
});
