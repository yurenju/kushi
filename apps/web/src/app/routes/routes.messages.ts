import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What a page says when there is nothing to show, and what needs an open vault or note. */
export const pageMessages = defineMessages("routes", {
  notFound: {
    about: "Heading of a page with an address Kushi does not have",
    en: "Page not found",
  },
  home: { about: "Link under that heading", en: "Go to the home page" },
  noteNotFound: {
    about: "Heading in place of a note: the address names none in the vault",
    en: "Note not found",
  },
  noteUnreadable: {
    about: "Heading in place of a note: it is there, but cannot be read",
    en: "Can’t open this note.",
  },
  pickANote: {
    about: "In the middle of the page while no note is open; the notes are at the left",
    en: "Choose a note on the left.",
  },
  newTaskNeedsVault: {
    about: "Notice after the shortcut for a new task, on the list of vaults",
    en: "Open a vault first to add a task.",
  },
  todayNeedsVault: {
    about: "Notice after the shortcut for today’s note, on the list of vaults",
    en: "Open a vault first to open today’s note.",
  },
  linkTooEarly: {
    about: "Notice after a link in a note is clicked before the vault’s files are known",
    en: "Still listing the files of the vault. Click again in a moment.",
  },
  linkNotFound: {
    about: "Notice after a link in a note is clicked. {note} is the note it names",
    en: "Can’t find the note “{note}”.",
  },
  linkNotANote: {
    about:
      "Notice after a link in a note is clicked. {file} is the file it leads to, an image or a PDF for one",
    en: "“{file}” isn’t a note, so it can’t be opened here.",
  },
});
