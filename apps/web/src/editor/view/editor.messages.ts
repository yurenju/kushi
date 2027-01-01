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
  webImage: {
    about:
      "In place of an image on another website, which is not loaded until the button after it is pressed. {host} is the site’s domain, such as example.com",
    en: "Image from {host}",
  },
  loadWebImage: {
    about: "Button after “Image from {host}”: loads the image and shows it there",
    en: "Load",
  },
  loadWebImageFrom: {
    about:
      "aria-label of the button that loads an image on another website. {host} is the site’s domain",
    en: "Load image from {host}",
  },
  openEmbedded: {
    about:
      "aria-label of the button on the title of a note embedded in another: opens that note. {note} is its name",
    en: "Open {note}",
  },
  embedMissing: {
    about:
      "Under the title of a note embedded in another, in place of its text: the vault has no such note. {note} is the name written",
    en: "Can’t find “{note}”",
  },
  embedOffline: {
    about: "Under the title of a note embedded in another, in place of its text",
    en: "Can’t show this offline",
  },
  embedUnloadable: {
    about: "Under the title of a note embedded in another, in place of its text",
    en: "Can’t load this",
  },
  embedEmpty: {
    about: "Under the title of a note embedded in another: there is no text in it",
    en: "This note is empty",
  },
  embedNoSection: {
    about:
      "Under the title of a part of a note embedded in another, in place of its text. {note} is the note’s name, {section} the heading or block of it that is not there",
    en: "“{note}” has no “{section}”",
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
