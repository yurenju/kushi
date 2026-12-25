import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of linking a task to a folder and its main note. */
export const taskFoldersMessages = defineMessages("task-folders", {
  link: {
    about: "Menu item of a task: opens a dialog that links it to a folder",
    en: "Link a folder…",
  },
  unlink: {
    about:
      "Menu item and button of a linked task: it is linked to its folder no more, the files stay",
    en: "Unlink folder",
  },
  openMainNote: { about: "Button: opens the main note of a task's folder", en: "Open main note" },
  opensMainNote: {
    about:
      "aria-label and tooltip of the task's box after a folder's name: a click opens the main note. {title}: the task's title; {status}: its status, as “Done”",
    en: "{title}, {status}, open main note",
  },
  opensOnTaskPage: {
    about:
      "aria-label and tooltip of the task's box after a folder's name: a click opens the task on the task page. {title}: the task's title; {status}: its status, as “Done”",
    en: "{title}, {status}, open on the task page",
  },

  inMainNote: {
    about: "In a linked task, in place of its description, over a button that opens the main note",
    en: "The description is in the main note.",
  },
  takenBy: {
    about:
      "In a task, when two are linked to one folder and it is the other's. {folder}: the folder; {title}: the title of the other task",
    en: "“{folder}” is already the folder of “{title}”. A folder can be linked to only one task.",
  },
  notListedYet: {
    about: "In a linked task, while the vault is still being listed. {folder}: its folder",
    en: "This task is linked to “{folder}”. The main note can’t be opened until the whole vault is listed.",
  },
  folderNotFound: {
    about: "In a linked task, when its folder is not there. {folder}: the folder",
    en: "Can’t find “{folder}”",
  },
  noMainNote: {
    about:
      "In a linked task, when its folder has no main note. {folder}: the folder; {file}: the main note's file name, README.md",
    en: "Can’t find {file} in “{folder}”",
  },
  makeOrChoose: {
    about:
      "Button under “Can’t find README.md in …”: opens a choice of making one or using a note of the folder",
    en: "Create or choose one…",
  },
  chooseAgain: {
    about: "Button: chooses another folder for a linked task",
    en: "Choose another folder…",
  },

  newTitle: {
    about: "Title of the dialog that makes a folder for a task. {title}: the task's title",
    en: "Create a folder for “{title}”",
  },
  name: { about: "Label of the box with the new folder's name", en: "Folder name" },
  where: {
    about: "Label of the button that chooses where the new folder goes",
    en: "Where to put it",
  },
  notChosen: { about: "On that button while no place has been chosen", en: "Not chosen yet" },
  chooseWhere: { about: "At the end of that button while no place has been chosen", en: "Choose…" },
  changeWhere: { about: "At the end of that button, which shows the place chosen", en: "Change…" },
  remembered: {
    about: "Under that button while no place has been chosen",
    en: "Kushi remembers your choice. You can change it later in Settings.",
  },
  whereGone: {
    about:
      "Under that button when the place chosen is not there any more. {folder}: the folder chosen",
    en: "Can’t find “{folder}”. It may have been moved or deleted. Choose another one, or put it back.",
  },
  whatHappens: {
    about:
      "At the end of that dialog: what its button does. {file}: the main note's file name, README.md",
    en: "Creates the main note {file} in the folder, moves the task’s description into it, and opens it.",
  },
  make: {
    about: "Button of that dialog: makes the folder and links the task to it",
    en: "Create and link",
  },
  existing: {
    about: "Button of that dialog: opens a choice of the folders there are",
    en: "Choose an existing folder…",
  },

  whichFolder: {
    about: "Title of the dialog with the folders there are. {title}: the task's title",
    en: "Link “{title}” to which folder?",
  },
  current: {
    about: "Beside the folder in that dialog that the task is linked to now",
    en: "Current",
  },
  alreadyLinked: {
    about: "Beside a folder in that dialog that belongs to another task",
    en: "Already linked",
  },
  linkedTo: {
    about: "Why a folder cannot be chosen. {title}: the title of the task it belongs to",
    en: "“{title}” is already linked to this folder.",
  },
  choose: { about: "Button of that dialog", en: "Choose" },

  noMainNoteYet: {
    about:
      "Title of the dialog for a folder with no main note. {folder}: the folder's name; {file}: the main note's file name, README.md",
    en: "“{folder}” has no {file} yet",
  },
  noteFilter: {
    about: "Placeholder of that dialog's box, which narrows the list of notes",
    en: "Filter by note name",
  },
  newMainNote: {
    about: "First choice in that dialog. {file}: the main note's file name, README.md",
    en: "Create a new {file}",
  },
  renamedTo: {
    about:
      "Beside a note in that dialog: choosing it renames it. {file}: the main note's file name, README.md",
    en: "Rename to {file}",
  },
  readingSettings: { about: "Why no new note can be made yet", en: "Loading settings…" },
  chooseNote: { about: "Button of that dialog: the note chosen becomes the main note", en: "Use" },

  linking: {
    about: "Notice when a task being linked is opened to be edited. {title}: its title",
    en: "Linking “{title}” to its folder. You can edit it once that’s done.",
  },
  linked: {
    about:
      "Notice, beside a button that opens the main note. {title}: the task's title; {folder}: the folder",
    en: "“{title}” is now linked to “{folder}”.",
  },
  notLinked: {
    about:
      "Notice, beside a button to try again. {title}: the task's title; {why}: a sentence that says why",
    en: "“{title}” wasn’t linked to a folder. Its description is still in the task. {why}",
  },
  unlinked: {
    about: "Notice, beside a button to undo it. {title}: the task's title; {folder}: the folder",
    en: "“{title}” is no longer linked to “{folder}”. The files are all still there.",
  },
  notLinkedAgain: {
    about:
      "Notice when undoing an unlink did nothing. {title}: the task's title; {folder}: the folder; {why}: a sentence that says why",
    en: "“{title}” wasn’t linked to “{folder}” again. {why}",
  },
  folderLinkedTo: {
    about:
      "Why a folder is not linked to a task again. {title}: the title of the task it is linked to now",
    en: "It’s already linked to “{title}”.",
  },
  taskLinkedTo: {
    about: "Why a task is not linked to a folder again. {folder}: the folder it is linked to now",
    en: "The task is already linked to “{folder}”.",
  },
  folderGone: {
    about: "Why a task is not linked to a folder again",
    en: "Can’t find the folder. It may have been moved or deleted.",
  },

  strayLabel: {
    about:
      "aria-label of the part of a main note's page that shows what the task has as its own description",
    en: "Description in the task",
  },
  strayWhy: {
    about: "Over that description",
    en: "The task has a description again that isn’t in the main note yet:",
  },
  moveIn: {
    about: "Button under that description: puts it at the end of the main note",
    en: "Move into main note",
  },
  notMovedIn: {
    about: "Notice after that button. {title}: the task's title; {why}: a sentence that says why",
    en: "The description of “{title}” wasn’t moved into the main note. {why}",
  },

  otherFiles: {
    about: "Heading under a main note's text, of the list of the other files in its folder",
    en: "Files in this folder",
  },
  moreFiles: {
    about: "Button at the end of that list: shows the rest. count: how many more there are",
    en: { one: "{count} more", other: "{count} more" },
  },

  noteNotFound: {
    about: "Why a task is not linked to a folder. {path}: the main note",
    en: "Can’t find “{path}”.",
  },
  noteNotText: {
    about:
      "Why a task is not linked to a folder: the file is not UTF-8 text. {path}: the main note",
    en: "“{path}” isn’t text that Kushi can read.",
  },
  noteNotRead: {
    about: "Why a task is not linked to a folder. {path}: the main note",
    en: "Can’t read “{path}”.",
  },
  noteKeepsChanging: {
    about: "Why a task is not linked to a folder. {path}: the main note",
    en: "“{path}” keeps being changed elsewhere.",
  },
  noteTooLarge: {
    about:
      "Why a task is not linked to a folder. {path}: the main note, which the task's description would be put in",
    en: "“{path}” would be too large with the description.",
  },
  noteNotWritten: {
    about: "Why a task is not linked to a folder. {path}: the main note",
    en: "Can’t write to “{path}”.",
  },
  noteUnsaved: {
    about: "Why a task is not linked to a folder. {path}: the main note, open and changed here",
    en: "“{path}” has changes that aren’t saved yet.",
  },
  templateNotRead: {
    about:
      "Why a task is not linked to a folder. {template}: the name of the template the main note starts from",
    en: "Can’t read the template “{template}”.",
  },
  nameInTheWay: {
    about: "Why a task is not linked to a folder. {path}: the main note to be made",
    en: "Can’t create “{path}”. A file with the name of one of its folders is in the way.",
  },
  tasksNotReadYet: {
    about: "Why a task is not linked to a folder",
    en: "The tasks haven’t been loaded yet.",
  },
  taskDeleted: { about: "Why a task is not linked to a folder", en: "This task has been deleted." },
  needsFolder: {
    about: "Why a task is not linked: the note chosen is at the top of the vault",
    en: "A main note has to be in a folder.",
  },
  tasksReadOnly: {
    about: "Why a description was not moved into a main note",
    en: "Tasks can’t be changed right now.",
  },
});
