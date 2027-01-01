import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The box that finds a note by its name (快速切換) or, after a >, a command (命令面板). */
export const quickSwitcherMessages = defineMessages("quick-switcher", {
  notesDialog: { about: "aria-label of the dialog while it finds notes", en: "Quick switcher" },
  notesBox: { about: "aria-label of the box while it finds notes", en: "Note name" },
  notesList: { about: "aria-label of the list of notes found", en: "Notes" },
  commandsDialog: {
    about: "aria-label of the dialog while it finds commands",
    en: "Command palette",
  },
  commandsBox: { about: "aria-label of the box while it finds commands", en: "Command name" },
  commandsList: { about: "aria-label of the list of commands found", en: "Commands" },
  commandsHeading: {
    about: "On a phone, over the commands found, which are after the notes in one list",
    en: "Commands",
  },
  placeholder: {
    about: "Placeholder of the box. {prefix} is what to type first to find commands: >",
    en: "Note name, or {prefix} for commands",
  },
  create: {
    about:
      "Last of the list, when no note is called what is typed: makes one. {name} is what is typed",
    en: "Create “{name}”",
  },
  noCommands: { about: "In place of the list", en: "No matching commands" },
  listing: {
    about: "In place of the list until the vault’s files are known",
    en: "Listing files…",
  },
  finding: {
    about: "In place of the list while the file that a pasted code stands for is looked for",
    en: "Looking for the file…",
  },
  noNotes: { about: "In place of the list", en: "No matching notes" },
});
