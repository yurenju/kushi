import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/**
 * The names Kushi gives files and folders in the vault. They are written
 * once, in the language the interface has then: no file is known by them,
 * but for a conflict copy, known by its form in every language. That form,
 * and the characters a file name may have, are what `pnpm check:static`
 * holds the translations to.
 */
export const fileNameMessages = defineMessages("file-names", {
  untitled: {
    about:
      "File name of a new note or canvas until the person names it, without its extension; a number goes after it when it is taken (“Untitled 2”). Also the folder for a task whose title has no character a folder can have",
    en: "Untitled",
  },
  folder: {
    about: "Name a new folder starts with, all selected to be typed over",
    en: "Untitled folder",
  },
  conflictMark: {
    about:
      "Goes right after the note’s name in the file name of a conflict copy: “Walk (Kushi conflict 12-25 10.30).md”. {when} is the date and time. Every device knows the copy by this form, so only the word after Kushi, the brackets (half or full width) and the space before them may be another",
    en: " (Kushi conflict {when})",
  },
  importMark: {
    about:
      "Goes right after the name of an imported file whose name was taken: “Walk (imported 12-25 10.30).md”. {when} is the date and time",
    en: " (imported {when})",
  },
});
