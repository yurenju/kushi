import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Dialogs that choose one folder, note or task from a list, with a box that filters it. */
export const choiceDialogMessages = defineMessages("choice-dialog", {
  folders: { about: "aria-label of the list of folders", en: "Folders" },
  notes: { about: "aria-label of the list of notes", en: "Notes" },
  tasks: { about: "aria-label of the list of tasks", en: "Tasks" },
  filterFolders: { about: "aria-label of the box that filters the folders", en: "Filter folders" },
  filterNotes: { about: "aria-label of the box that filters the notes", en: "Filter notes" },
  filterTasks: { about: "aria-label of the box that filters the tasks", en: "Filter tasks" },
  typeFolder: {
    about: "Placeholder of the box that filters the folders",
    en: "Type a folder’s name to filter",
  },
  typeNote: {
    about: "Placeholder of the box that filters the notes",
    en: "Type a note’s name to filter",
  },
  noFolders: {
    about: "In place of the list, when none has what is typed",
    en: "No matching folders",
  },
  noNotes: { about: "In place of the list, when none has what is typed", en: "No matching notes" },
  noTasks: { about: "In place of the list, when none has what is typed", en: "No matching tasks" },
  more: {
    about: "Under a long list, which shows only some: {count} more match what is typed",
    en: {
      one: "{count} more. Type a name to narrow it down.",
      other: "{count} more. Type a name to narrow them down.",
    },
  },
});
