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
    about: "In the dialog while the notes, tasks and canvases that use it are looked for",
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
  tasksOfFolder: {
    about:
      "Warning in the dialog for a folder, over a list of the {count} tasks linked to it. Its main note is their description",
    en: {
      one: "{count} task is linked to this folder. Once it is deleted, the task loses its folder and description:",
      other:
        "{count} tasks are linked to this folder. Once it is deleted, they lose their folder and description:",
    },
  },
  tasksOfFolderInside: {
    about:
      "Warning in the dialog for a folder, over a list of the {count} tasks linked to folders inside it, which go too",
    en: {
      one: "{count} task is linked to a folder in it. Once it is deleted, the task loses its folder and description:",
      other:
        "{count} tasks are linked to folders in it. Once it is deleted, they lose their folders and descriptions:",
    },
  },
  taskOfMainNote: {
    about: "Warning in the dialog for a note, over the title of the one task whose main note it is",
    en: "It is the main note of this task. Once it is deleted, the task has no main note:",
  },
  tasksLinkToFile: {
    about: "Warning in the dialog for a file, over a list of the {count} tasks",
    en: {
      one: "The description of {count} task links to it. Once it is deleted, the link won’t work:",
      other:
        "The descriptions of {count} tasks link to it. Once it is deleted, the links won’t work:",
    },
  },
  tasksLinkIntoFolder: {
    about: "Warning in the dialog for a folder, over a list of the {count} tasks",
    en: {
      one: "The description of {count} task links to files in it. Once they are deleted, the links won’t work:",
      other:
        "The descriptions of {count} tasks link to files in it. Once they are deleted, the links won’t work:",
    },
  },
  publishedFile: {
    about:
      "Warning in the dialog for a note that is published on the person’s own website: deleting the note does not take the article down",
    en: "Its article stays on the website.",
  },
  publishedInFolder: {
    about:
      "The same warning in the dialog for a folder, over a list of the {count} published notes in it",
    en: {
      one: "{count} note in it is published. Its article stays on the website.",
      other: "{count} notes in it are published. Their articles stay on the website.",
    },
  },
  unpublishFirst: {
    about:
      "After either of those. “Unpublish” is a command in the note’s menu, which takes the article off the website",
    en: "To take it down, unpublish the note before you delete it.",
  },
  unreadPublished: {
    about:
      "Small print in the dialog: {count} notes to delete that this device doesn’t have, so whether their articles are on the website isn’t known",
    en: {
      one: "Couldn’t read {count} note to be deleted, so it isn’t known whether it’s published.",
      other:
        "Couldn’t read {count} notes to be deleted, so it isn’t known whether they’re published.",
    },
  },
  doneTask: {
    about: "In those lists of tasks: one that is done. {title} is the task’s title",
    en: "{title} (done)",
  },
  cancelledTask: {
    about: "In those lists of tasks: one that was given up. {title} is the task’s title",
    en: "{title} (cancelled)",
  },
  canvasesUseFile: {
    about:
      "Warning in the dialog for a file, over a list of the {count} canvases with it on a card, as a group’s image or in a text",
    en: {
      one: "{count} canvas uses it. Once it is deleted, the canvas won’t find it:",
      other: "{count} canvases use it. Once it is deleted, they won’t find it:",
    },
  },
  canvasesUseFolder: {
    about: "Warning in the dialog for a folder, over a list of the {count} canvases",
    en: {
      one: "{count} canvas outside the folder uses files in it:",
      other: "{count} canvases outside the folder use files in it:",
    },
  },
  moreUses: {
    about: "Last line of a list of tasks or of canvases, which shows only some of them",
    en: { one: "{count} more", other: "{count} more" },
  },
  fileNotUsed: {
    about: "Only for a screen reader, in the dialog",
    en: "No tasks, notes or canvases use it.",
  },
  folderNotUsed: {
    about: "Only for a screen reader, in the dialog",
    en: "No tasks use the folder, and no notes or canvases outside it use files in it.",
  },
  unread: {
    about:
      "In the dialog: how many notes could not be read, so whether they link to it is not known",
    en: {
      one: "{count} note couldn’t be read, so it wasn’t checked.",
      other: "{count} notes couldn’t be read, so they weren’t checked.",
    },
  },
  unreadCanvases: {
    about:
      "In the dialog: how many canvases could not be read, or are damaged, so whether they use it is not known",
    en: {
      one: "{count} canvas couldn’t be read, so it wasn’t checked.",
      other: "{count} canvases couldn’t be read, so they weren’t checked.",
    },
  },
  unreadTasks: {
    about: "In the dialog: the tasks could not be read, so whether one uses it is not known",
    en: "The tasks couldn’t be read, so they weren’t checked.",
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
