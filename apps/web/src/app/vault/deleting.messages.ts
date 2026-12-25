import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Deleting (刪除) a file or a folder: the dialog that asks, and how it went. */
export const deletingMessages = defineMessages("deleting", {
  file: { about: "Title of the dialog. {name} is the file", en: "Delete “{name}”?" },
  emptyFolder: {
    about: "Title of the dialog. {name} is a folder with no files in it",
    en: "Delete the folder “{name}”?",
  },
  folder: {
    about: "Title of the dialog. {name} is a folder with {count} files in it",
    en: {
      one: "Delete the folder “{name}” and the {count} file in it?",
      other: "Delete the folder “{name}” and the {count} files in it?",
    },
  },
  toVaultTrash: {
    about: "Under that title: what becomes of it",
    en: "Goes to the .trash folder in the vault.",
  },
  toTrash: {
    about: "Under that title: what becomes of it",
    en: "Goes to the trash, where it can be restored for 30 days.",
  },
  checking: {
    about: "In the dialog while the notes that link to it are looked for",
    en: "Checking links…",
  },
  linkedToFile: {
    about: "Warning in the dialog, over a list of the {count} notes",
    en: {
      one: "{count} note links to it. Once it is deleted, the link won’t work:",
      other: "{count} notes link to it. Once it is deleted, the links won’t work:",
    },
  },
  linkedIntoFolder: {
    about: "Warning in the dialog, over a list of the {count} notes",
    en: {
      one: "{count} note outside the folder links to files in it:",
      other: "{count} notes outside the folder link to files in it:",
    },
  },
  moreNotes: {
    about: "Last line of that list, which shows only some of them",
    en: { one: "{count} more", other: "{count} more" },
  },
  fileNotLinked: { about: "Only for a screen reader, in the dialog", en: "No notes link to it." },
  folderNotLinked: {
    about: "Only for a screen reader, in the dialog",
    en: "No notes outside the folder link to files in it.",
  },
  unread: {
    about:
      "In the dialog: how many notes could not be read, so whether they link to it is not known",
    en: {
      one: "{count} note couldn’t be read, so it wasn’t checked.",
      other: "{count} notes couldn’t be read, so they weren’t checked.",
    },
  },
  delete: { about: "Red button of the dialog", en: "Delete" },
  inVaultTrash: {
    about: "Notice once it is done. {name} is the file or folder",
    en: "Moved “{name}” to .trash.",
  },
  inTrash: {
    about: "Notice once it is done. {name} is the file or folder",
    en: "Moved “{name}” to the trash.",
  },
  gone: {
    about: "Notice. {name} is the file or folder",
    en: "“{name}” wasn’t deleted. It is no longer where it was.",
  },
  changing: {
    about: "Notice. {name} is the file",
    en: "“{name}” wasn’t deleted. It keeps being changed elsewhere.",
  },
  unsaved: {
    about: "Notice. {name} is the note",
    en: "“{name}” wasn’t deleted. It has changes that aren’t saved yet.",
  },
  failed: { about: "Notice. {name} is the file or folder", en: "“{name}” wasn’t deleted." },
  partlyChanging: {
    about:
      "Notice: only some of a folder was deleted. {name} is the folder, {failed} is a file in it",
    en: "“{name}” was only partly deleted. “{failed}” keeps being changed elsewhere.",
  },
  partlyUnsaved: {
    about:
      "Notice: only some of a folder was deleted. {name} is the folder, {failed} is a file in it",
    en: "“{name}” was only partly deleted. “{failed}” has changes that aren’t saved yet.",
  },
  partlyFailed: {
    about:
      "Notice: only some of a folder was deleted. {name} is the folder, {failed} is a file or folder in it",
    en: "“{name}” was only partly deleted. “{failed}” can’t be deleted.",
  },
  partlyNotEmpty: {
    about: "Notice: only some of a folder was deleted. {name} is the folder",
    en: "“{name}” was only partly deleted. It still has files that Kushi doesn’t list or that were just put there.",
  },
  folderChanging: {
    about:
      "Notice: nothing of a folder was deleted. {name} is the folder, {failed} is a file in it",
    en: "“{name}” wasn’t deleted. “{failed}” keeps being changed elsewhere.",
  },
  folderUnsaved: {
    about:
      "Notice: nothing of a folder was deleted. {name} is the folder, {failed} is a file in it",
    en: "“{name}” wasn’t deleted. “{failed}” has changes that aren’t saved yet.",
  },
  folderFailed: {
    about:
      "Notice: nothing of a folder was deleted. {name} is the folder, {failed} is a file or folder in it",
    en: "“{name}” wasn’t deleted. “{failed}” can’t be deleted.",
  },
  folderNotEmpty: {
    about: "Notice: nothing of a folder was deleted. {name} is the folder",
    en: "“{name}” wasn’t deleted. It still has files that Kushi doesn’t list or that were just put there.",
  },
});
