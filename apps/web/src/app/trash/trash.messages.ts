import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

export const trashMessages = defineMessages("trash", {
  title: {
    about: "Heading of the page with the files deleted from the vault, which can be restored",
    en: "Trash",
  },
  intro: {
    about: "Under the heading. {vault}: the vault’s name",
    en: "Files deleted from “{vault}” stay for 30 days, then they are deleted for good.",
  },
  loading: { about: "Where the list is to be, until it is read", en: "Loading…" },
  empty: { about: "In place of the list, when there is nothing in it", en: "The trash is empty." },
  offline: {
    about: "In place of the list, or of a deleted file, when the server cannot be reached",
    en: "The trash cannot be shown offline, because deleted files are only on the server.",
  },
  failed: {
    about: "In place of the list, when the server failed",
    en: "The trash could not be loaded.",
  },
  blank: {
    about: "Under the name of a deleted note, in place of its first words: it has no text",
    en: "Blank note",
  },
  topFolder: {
    about: "Where a deleted file was, in its row: in no folder, but at the top of the vault",
    en: "Top of the vault",
  },
  deletedAt: {
    about: "In the row of a deleted file, under the heading of the day. {time}: as “09:05”",
    en: "Deleted {time}",
  },
  daysLeft: {
    about: "In the row of a deleted file: how long it can still be restored",
    en: { one: "{count} day left", other: "{count} days left" },
  },
  lastDay: {
    about: "As “2 days left”, when it is less than one",
    en: "Less than a day left",
  },
  restore: { about: "Button: puts a deleted file, or those selected, back", en: "Restore" },
  restoring: { about: "On that button, while it goes on", en: "Restoring…" },
  restoreNamed: {
    about: "What a screen reader says for the button “Restore” in a row. {name}: the file",
    en: "Restore “{name}”",
  },
  cannotRestoreOffline: {
    about: "Why the buttons “Restore” are off",
    en: "Files cannot be restored offline.",
  },
  select: {
    about: "Button above the list: boxes appear in the rows, to restore several at once",
    en: "Select",
  },
  stopSelecting: { about: "The same button, once the boxes are there", en: "Stop selecting" },
  selectAll: { about: "Button of the bar under the list: checks every box", en: "Select all" },
  selected: {
    about: "In the bar under the list: how many files are selected",
    en: { one: "{count} selected", other: "{count} selected" },
  },
  selection: {
    about: "What a screen reader calls the bar under the list, with “Select all” and “Restore”",
    en: "Selected files",
  },
  fileDeleted: {
    about:
      "Above a deleted file that is looked at, {left}: how long it can still be restored, as “2 days left.”; {date}: as “December 31”; {time}: as “09:05”; {folder}: where it was",
    en: "Deleted from “{folder}” on {date} at {time}. {left}",
  },
  fileDeletedAtTop: {
    about:
      "The same, for a file that was in no folder. {date}: as “December 31”; {time}: as “09:05”; {left}: as “2 days left.”",
    en: "Deleted from the top of the vault on {date} at {time}. {left}",
  },
  fileDaysLeft: {
    about: "The end of the one before: how long the file can still be restored",
    en: { one: "{count} day left.", other: "{count} days left." },
  },
  fileLastDay: {
    about: "As “2 days left.”, when it is less than one",
    en: "Less than a day left.",
  },
  loadingFile: { about: "In place of a deleted file, until it is read", en: "Loading…" },
  fileFailed: {
    about: "In place of a deleted file, when the server failed",
    en: "The file could not be loaded.",
  },
  canvasNotShown: {
    about: "In place of a deleted canvas",
    en: "A canvas can only be opened once it is restored.",
  },
  fileNotShown: {
    about: "In place of a deleted file that is neither a note nor an image, such as a PDF",
    en: "This file can only be opened once it is restored.",
  },
  imageBroken: {
    about: "In place of a deleted image the browser cannot draw",
    en: "This image cannot be displayed.",
  },
  gone: {
    about: "In place of a deleted file that is no longer in the trash",
    en: "This file is no longer in the trash. It was restored, or its 30 days are over.",
  },
  backToTrash: { about: "Link under that, to the list", en: "Back to the trash" },

  restored: {
    about: "Notice. {name}: the file; {folder}: where it is again",
    en: "Restored “{name}” to “{folder}”.",
  },
  restoredToTop: {
    about: "The same, for a file that is in no folder. {name}: the file",
    en: "Restored “{name}” to the top of the vault.",
  },
  restoredAs: {
    about:
      "Notice. {name}: the name the file has now; {folder}: where it is; {taken}: the name it had, which another file there has",
    en: "Restored as “{name}”, because “{folder}” already has “{taken}”.",
  },
  restoredAsAtTop: {
    about:
      "The same, for a file that is in no folder. {name}: its name now; {taken}: the name it had",
    en: "Restored as “{name}”, because the top of the vault already has “{taken}”.",
  },
  open: { about: "Button of the notice: opens the file restored", en: "Open" },
  restoredMany: {
    about: "Notice, once several are restored",
    en: { one: "Restored {count} file.", other: "Restored {count} files." },
  },
  renamed: {
    about:
      "A line under that notice. {path}: where the file was, which another has now; {name}: its name now",
    en: "“{path}” already exists, so the restored file is “{name}”.",
  },
  noneRestored: {
    about: "Notice, when none of several could be restored; why is under it",
    en: "No files were restored.",
  },
  notRestoredOffline: {
    about: "Notice. {name}: the file",
    en: "“{name}” was not restored, because Kushi is offline.",
  },
  notRestoredFailed: {
    about: "Notice, when the server failed. {name}: the file",
    en: "“{name}” could not be restored. Try again.",
  },
  notRestoredGone: {
    about: "Notice. {name}: the file",
    en: "“{name}” is no longer in the trash. It was restored, or its 30 days are over.",
  },
  notRestoredFolderTaken: {
    about: "Notice. {name}: the file; {folder}: where it was",
    en: "“{name}” was not restored and is still in the trash, because there is now a file where “{folder}” was.",
  },
  manyOffline: {
    about: "A line under the notice of restoring several: why some were not",
    en: {
      one: "{count} was not restored, because Kushi is offline.",
      other: "{count} were not restored, because Kushi is offline.",
    },
  },
  manyFailed: {
    about: "As the one before, when the server failed",
    en: { one: "{count} could not be restored.", other: "{count} could not be restored." },
  },
  manyGone: {
    about: "As the one before",
    en: {
      one: "{count} is no longer in the trash.",
      other: "{count} are no longer in the trash.",
    },
  },
  manyFolderTaken: {
    about: "As the one before",
    en: {
      one: "{count} was not restored, because there is now a file where its folder was.",
      other: "{count} were not restored, because there is now a file where their folder was.",
    },
  },
});
