import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Renaming and moving a file or a folder: the dialog that chooses where to, why it did not go, and the links to it. */
export const movingMessages = defineMessages("moving", {
  title: {
    about: "Title of the dialog that chooses a folder. {name} is the file or folder to move",
    en: "Move “{name}” to…",
  },
  move: { about: "Button of that dialog", en: "Move" },
  renamingNow: {
    about:
      "aria-label of the small ring after a file’s or folder’s name in a list, while it is being renamed",
    en: "Renaming…",
  },
  movingNow: {
    about: "The same, while it is being moved to another folder",
    en: "Moving…",
  },
  here: { about: "Beside the folder in the list that it is in now", en: "Current location" },
  has: {
    about: "Beside a folder in the list it cannot go to. {name} is what has its name there",
    en: "Already has “{name}”",
  },
  topHas: {
    about:
      "Problem in that dialog: the vault’s top level is chosen. {name} is what has its name there",
    en: "The top of the vault already has “{name}”.",
  },
  folderHas: {
    about: "Problem in that dialog. {folder} is the folder chosen, {name} what has its name there",
    en: "“{folder}” already has “{name}”.",
  },
  notRenamedExists: {
    about:
      "Notice. {name} is the file or folder that was to be renamed, {taken} is what has the name there already",
    en: "“{name}” wasn’t renamed. “{taken}” is already there.",
  },
  notRenamedGone: {
    about: "Notice. {name} is the file or folder that was to be renamed",
    en: "“{name}” wasn’t renamed. It is no longer where it was.",
  },
  notRenamedChanging: {
    about: "Notice. {name} is the file or folder that was to be renamed",
    en: "“{name}” wasn’t renamed. It keeps being changed elsewhere.",
  },
  notRenamedFailed: {
    about: "Notice. {name} is the file or folder that was to be renamed",
    en: "“{name}” wasn’t renamed.",
  },
  notRenamedBadName: {
    about: "Notice. {name} is the file or folder that was to be renamed",
    en: "“{name}” wasn’t renamed. This computer can’t use that name.",
  },
  notRenamedUnsynced: {
    about:
      "Notice. {name} is the file or folder that was to be renamed, {file} is the file, it or one in it",
    en: "“{name}” wasn’t renamed. “{file}” isn’t synced to the server.",
  },
  notRenamedLinksUnsynced: {
    about:
      "Notice. {name} is the file or folder that was to be renamed, {file} is a note that links to it",
    en: "“{name}” wasn’t renamed. “{file}” has links to update, but isn’t synced to the server yet.",
  },
  notMovedExists: {
    about:
      "Notice. {name} is the file or folder that was to be moved, {taken} is what has the name there already",
    en: "“{name}” wasn’t moved. “{taken}” is already there.",
  },
  notMovedGone: {
    about: "Notice. {name} is the file or folder that was to be moved",
    en: "“{name}” wasn’t moved. It is no longer where it was.",
  },
  notMovedChanging: {
    about: "Notice. {name} is the file or folder that was to be moved",
    en: "“{name}” wasn’t moved. It keeps being changed elsewhere.",
  },
  notMovedFailed: {
    about: "Notice. {name} is the file or folder that was to be moved",
    en: "“{name}” wasn’t moved.",
  },
  notMovedBadName: {
    about: "Notice. {name} is the file or folder that was to be moved",
    en: "“{name}” wasn’t moved. This computer can’t use that name.",
  },
  notMovedUnsynced: {
    about:
      "Notice. {name} is the file or folder that was to be moved, {file} is the file, it or one in it",
    en: "“{name}” wasn’t moved. “{file}” isn’t synced to the server.",
  },
  notMovedLinksUnsynced: {
    about:
      "Notice. {name} is the file or folder that was to be moved, {file} is a note that links to it",
    en: "“{name}” wasn’t moved. “{file}” has links to update, but isn’t synced to the server yet.",
  },
  partlyExists: {
    about:
      "Notice: a folder’s files moved up to one of them. {folder} is the folder, {name} that file, {taken} what has its name there",
    en: "“{folder}” was only partly moved. “{name}” wasn’t moved: “{taken}” is already there.",
  },
  partlyGone: {
    about:
      "Notice: a folder’s files moved up to one of them. {folder} is the folder, {name} that file",
    en: "“{folder}” was only partly moved. “{name}” is no longer where it was.",
  },
  partlyChanging: {
    about:
      "Notice: a folder’s files moved up to one of them. {folder} is the folder, {name} that file",
    en: "“{folder}” was only partly moved. “{name}” wasn’t moved: it keeps being changed elsewhere.",
  },
  partlyFailed: {
    about:
      "Notice: a folder’s files moved up to one of them. {folder} is the folder, {name} that file",
    en: "“{folder}” was only partly moved. “{name}” wasn’t moved.",
  },
  checkingLinks: {
    about:
      "Notice while the notes that link to it are looked for. {done} of {total} notes are read",
    en: "Checking links {done}/{total}",
  },
  updatingLinks: {
    about: "Notice while the links to it are rewritten. {done} of {total} files are written",
    en: "Updating links {done}/{total}",
  },
  noLinks: {
    about: "Notice once it is moved: nothing linked to it",
    en: "No links needed updating.",
  },
  notesUpdated: {
    about: "Notice once it is moved: how many notes had their links to it rewritten",
    en: { one: "Updated the links in {count} note.", other: "Updated the links in {count} notes." },
  },
  canvasesUpdated: {
    about: "Notice once it is moved: how many canvases had their links to it rewritten",
    en: {
      one: "Updated the links in {count} canvas.",
      other: "Updated the links in {count} canvases.",
    },
  },
  bothUpdated: {
    about:
      "Notice once it is moved: {notes} notes and {canvases} canvases had their links to it rewritten",
    en: "Updated the links. Notes: {notes}, canvases: {canvases}.",
  },
  someNotesUpdated: {
    about: "{updated} in someLeft: how many notes had their links rewritten",
    en: { one: "Updated the links in {count} note.", other: "Updated the links in {count} notes." },
  },
  someCanvasesUpdated: {
    about: "{updated} in someLeft: how many canvases had their links rewritten",
    en: {
      one: "Updated the links in {count} canvas.",
      other: "Updated the links in {count} canvases.",
    },
  },
  someBothUpdated: {
    about: "{updated} in someLeft: {notes} notes and {canvases} canvases had their links rewritten",
    en: "Updated the links. Notes: {notes}, canvases: {canvases}.",
  },
  notesLeft: {
    about: "Notice, over a list of the notes whose links to it could not be rewritten",
    en: {
      one: "The links in {count} note weren’t updated:",
      other: "The links in {count} notes weren’t updated:",
    },
  },
  canvasesLeft: {
    about: "Notice, over a list of the canvases whose links to it could not be rewritten",
    en: {
      one: "The links in {count} canvas weren’t updated:",
      other: "The links in {count} canvases weren’t updated:",
    },
  },
  bothLeft: {
    about:
      "Notice, over a list of the {notes} notes and {canvases} canvases whose links to it could not be rewritten",
    en: "These links weren’t updated. Notes: {notes}, canvases: {canvases}:",
  },
  tasksUpdated: {
    about:
      "Notice once it is moved, alone or after notesUpdated: how many tasks had links to it rewritten in their descriptions",
    en: {
      one: "Updated the links in the description of {count} task.",
      other: "Updated the links in the descriptions of {count} tasks.",
    },
  },
  tasksLeft: {
    about:
      "Notice once it is moved, alone or after notesUpdated: the file the tasks are in is unreadable or from a newer Kushi",
    en: "The tasks file can’t be changed, so links in task descriptions weren’t updated.",
  },
  andTasks: {
    about:
      "Two sentences in one notice, {first} then {second}: one says what was updated in tasks (tasksUpdated), or was not, the other the same of notes and canvases (notesUpdated, someLeft)",
    en: "{first} {second}",
  },
  someLeft: {
    about:
      "Two sentences in one notice: {updated} says what was updated (someNotesUpdated), {left} what was not (notesLeft)",
    en: "{updated} {left}",
  },
});
