import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What the editor itself says, in and around the note’s text. */
export const editorMessages = defineMessages("editor", {
  imageMissing: {
    about: "In place of an image: the vault has no such file. {file} is its name",
    en: "Can’t find {file}",
  },
  imageOffline: {
    about: "In place of an image. {file} is its file’s name",
    en: "Can’t show {file} offline",
  },
  imageUnloadable: {
    about: "In place of an image. {file} is its file’s name",
    en: "Can’t load {file}",
  },
  suggestions: {
    about: "aria-label of the list of files to link to, which opens on typing [[",
    en: "Link suggestions",
  },
  listing: {
    about: "In place of that list until the vault’s files are known",
    en: "Listing files…",
  },
  noFiles: { about: "In place of that list, when none has what is typed", en: "No matching files" },
  editLink: {
    about:
      "Button beside a link’s address, which shows on hover: puts the caret in the link’s source",
    en: "Edit",
  },
  copyCode: { about: "Button at the top right of a block of code", en: "Copy" },
  showTableSource: {
    about:
      "Button at the top right of a table in a note: shows the Markdown it is written in, to edit that",
    en: "Source",
  },
  showTable: {
    about: "The same button while the Markdown is shown: shows it as a table again",
    en: "Table",
  },
});
