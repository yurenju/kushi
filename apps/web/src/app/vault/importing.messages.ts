import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Importing (匯入) files and folders dropped on the sidebar: a one-time copy into the vault. */
export const importingMessages = defineMessages("importing", {
  dropInto: {
    about:
      "Beside the folder, or at the vault’s top, that files dragged there would go to. {name} is the folder’s or the vault’s name",
    en: "Import into “{name}”",
  },
  unreadable: {
    about: "Notice. {name} is a file or folder among those dropped",
    en: "Can’t read “{name}”, so nothing was imported.",
  },
  title: {
    about: "Title of the dialog. {name} is the file or folder dropped, {vault} the vault’s name",
    en: "Import “{name}” into “{vault}”?",
  },
  titleSeveral: {
    about:
      "Title of the dialog when several were dropped at once: {count} files and folders, {name} the first. {vault} is the vault’s name",
    en: "Import {count} items, “{name}” and more, into “{vault}”?",
  },
  where: { about: "Name of a line in the dialog: the folder they go to", en: "Into" },
  change: { about: "Button at the end of that line: lists the folders", en: "Change" },
  notes: { about: "Name of a line in the dialog: how many notes", en: "Notes" },
  others: {
    about: "Name of a line in the dialog: how many files that are not notes",
    en: "Other files",
  },
  size: { about: "Name of a line in the dialog", en: "Total size" },
  leftOut: {
    about:
      "Name of a line in the dialog: how many files and folders are left out by the vault’s rules",
    en: "Not imported",
  },
  noteCount: { about: "At the end of the line Notes", en: "{count}" },
  fileCount: { about: "At the end of the lines Other files and Not imported", en: "{count}" },
  onceFolder: {
    about: "Text of the dialog. {name} is the folder dropped, {vault} the vault’s name",
    en: "This is a one-time copy. After the import, the folder “{name}” on this computer has no link with “{vault}”, and changes made there won’t reach it.",
  },
  onceFile: {
    about: "Text of the dialog. {name} is the file dropped, {vault} the vault’s name",
    en: "This is a one-time copy. After the import, “{name}” on this computer has no link with “{vault}”, and changes made there won’t reach it.",
  },
  onceSeveral: {
    about: "Text of the dialog when several were dropped at once. {vault} is the vault’s name",
    en: "This is a one-time copy. After the import, the files and folders on this computer have no link with “{vault}”, and changes made there won’t reach it.",
  },
  import: { about: "Button of the dialog", en: "Import" },
  running: {
    about:
      "Heading of the sync status’s details while the import goes on. {name} is the file or folder dropped",
    en: "Importing “{name}”",
  },
  runningSeveral: {
    about:
      "The same when several were dropped at once: {count} files and folders, {name} the first",
    en: "Importing {count} items, “{name}” and more",
  },
  notesDone: {
    about: "Notice once it is done. {folder} is where they went",
    en: {
      one: "Imported {count} note into “{folder}”.",
      other: "Imported {count} notes into “{folder}”.",
    },
  },
  othersDone: {
    about: "Notice once it is done, none of the files a note. {folder} is where they went",
    en: {
      one: "Imported {count} file into “{folder}”.",
      other: "Imported {count} files into “{folder}”.",
    },
  },
  bothDone: {
    about:
      "Notice once it is done: {notes} notes and {others} other files. {folder} is where they went",
    en: "Imported into “{folder}”. Notes: {notes}, other files: {others}.",
  },
  allThere: {
    about: "Notice once it is done: the same files were in {folder} before",
    en: "“{folder}” already has these files, so nothing was imported.",
  },
  nothing: {
    about: "Notice once it is done: every file is left out by the rules, or could not be imported",
    en: "There were no files to import.",
  },
  noteCopies: {
    about: "In the same notice. {mark} is what follows the name of such a copy",
    en: {
      one: "{count} note has the name of one that was there but different content, so it was saved as “…{mark}”.",
      other:
        "{count} notes have the names of ones that were there but different content, so they were saved as “…{mark}”.",
    },
  },
  fileCopies: {
    about:
      "In the same notice, when some are not notes. {mark} is what follows the name of such a copy",
    en: {
      one: "{count} file has the name of one that was there but different content, so it was saved as “…{mark}”.",
      other:
        "{count} files have the names of ones that were there but different content, so they were saved as “…{mark}”.",
    },
  },
  failed: {
    about: "In the same notice: how many could not be read or written",
    en: { one: "{count} file wasn’t imported.", other: "{count} files weren’t imported." },
  },
  tooLarge: {
    about: "In the same notice, over a list of them. {limit} is the most the server takes: 100 MB",
    en: {
      one: "{count} file is over the {limit} limit and wasn’t imported:",
      other: "{count} files are over the {limit} limit and weren’t imported:",
    },
  },
  tooLargeEach: {
    about:
      "In the same notice, over a list of them. {notes} is the most the server takes of a note, {others} of another file: 100 MB",
    en: {
      one: "{count} file is over the limit ({notes} for notes, {others} for other files) and wasn’t imported:",
      other:
        "{count} files are over the limit ({notes} for notes, {others} for other files) and weren’t imported:",
    },
  },
  tooLargeFile: {
    about: "A line of that list. {name} is the file’s name, {size} its size: 120 MB",
    en: "{name} ({size})",
  },
  moreFiles: {
    about: "Last line of that list, which shows only some of them",
    en: { one: "{count} more", other: "{count} more" },
  },
});
