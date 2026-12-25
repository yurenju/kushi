import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of the daily notes: the head of a day's page, its calendar, and where its note goes. */
export const dailyNotesMessages = defineMessages("daily-notes", {
  changeDay: {
    about:
      "aria-label of the group of links beside the name of a daily note: the day before, today, the day after, and the calendar",
    en: "Change day",
  },
  previousDay: {
    about: "aria-label of the link to the daily note of the day before the one shown",
    en: "Previous day",
  },
  nextDay: {
    about: "aria-label of the link to the daily note of the day after the one shown",
    en: "Next day",
  },
  chooseDate: {
    about: "aria-label of the button that opens the calendar, and of the dialog the calendar is in",
    en: "Choose a date",
  },

  previousMonth: {
    about: "aria-label of the calendar's button to the month before",
    en: "Previous month",
  },
  nextMonth: { about: "aria-label of the calendar's button to the month after", en: "Next month" },
  dayWithNote: {
    about:
      "aria-label of a day in the calendar that has a daily note. {date}: the day in full, with its day of the week",
    en: "{date}, has a note",
  },
  dayWithoutNote: {
    about:
      "aria-label of a day in the calendar that has no daily note. {date}: the day in full, with its day of the week",
    en: "{date}, no note",
  },
  legend: {
    about: "Under the calendar, after a dot: what the dot under a day means",
    en: "Days with a note",
  },

  notMadeYet: {
    about:
      "On the page of a day that has no note yet, over the empty text. {path}: the file that writing will make",
    en: "No note for this day yet. Start writing to create {path}",
  },
  chooseFolderToday: {
    about:
      "On today's page while the vault has no folder for daily notes, over the button that chooses one",
    en: "Choose a folder for daily notes to write today’s note here.",
  },
  chooseFolderThatDay: {
    about:
      "On the page of another day than today while the vault has no folder for daily notes, over the button that chooses one",
    en: "Choose a folder for daily notes to write this day’s note here.",
  },
  chooseFolder: {
    about: "Button on a day's page that opens a dialog to choose the folder for daily notes",
    en: "Choose a folder…",
  },
  folderGone: {
    about:
      "On a day's page, when the folder chosen for daily notes is not in the vault any more. {folder}: its path",
    en: "Can’t find “{folder}”. It may have been moved or deleted. Put it back, or choose another one.",
  },
  noFolderChosen: {
    about:
      "Why what was written on a day's page is not saved: the vault has no folder for daily notes",
    en: "No folder for daily notes has been chosen.",
  },
  folderNotFound: {
    about:
      "Why what was written on a day's page is not saved: the folder for daily notes is gone. {folder}: its path",
    en: "Can’t find the folder for daily notes, “{folder}”.",
  },

  templateNotFound: {
    about:
      "Notice when a new daily note could not start from its template, as the file is gone. {template}: the template's name",
    en: "Can’t find the template “{template}”. This note starts blank.",
  },
  templateNotRead: {
    about:
      "Notice when a new daily note could not start from its template, as the file could not be read; beside it a button tries again. {template}: the template's name",
    en: "Can’t read the template “{template}”. This note starts blank.",
  },
});
