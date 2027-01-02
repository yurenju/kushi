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
  makeMainNote: {
    about:
      "Button under “Can’t find README.md in …”: makes one and opens it. {file}: the main note's file name, README.md",
    en: "Create {file}",
  },
  chooseAgain: {
    about: "Button: chooses another folder for a linked task",
    en: "Choose another folder…",
  },

  newTitle: {
    about: "Title of the second step: making a folder for a task. {title}: the task's title",
    en: "Create a new folder for “{title}”",
  },
  name: { about: "Label of the box with the new folder's name", en: "New folder name" },
  where: {
    about: "Label of the button that shows and chooses the folder the new one is made in",
    en: "Create it in",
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
  onlyThisTime: {
    about:
      "Under that button when it shows another place than the one in the settings. {folder}: the one in the settings, which stays",
    en: "Only this folder goes here. The default is still “{folder}”.",
  },
  willCreate: {
    about:
      "Label of a small tree in that step: the folder it goes in, in that the new folder, in that README.md",
    en: "This creates",
  },
  isNew: { about: "Beside the new folder in that tree", en: "New" },
  make: {
    about: "Button of that step: makes the folder and links the task to it",
    en: "Create and link",
  },
  back: { about: "Button of the second and third steps: to the one before", en: "Back" },

  whereQuestion: {
    about:
      "Title of the third step: a choice of the folder the new one is made in. {name}: the new folder's name",
    en: "Create “{name}” in which folder?",
  },
  whereAbout: {
    about: "Over the list of folders in that step: what choosing one does",
    en: "The new folder is created in the one you choose, just this once",
  },
  whereAboutFirst: {
    about:
      "The same while none is set in the settings: the one chosen is set there, for the folders of later tasks too",
    en: "The new folder is created in the one you choose, and Kushi remembers it",
  },
  isDefault: {
    about: "Beside the folder in that list that the settings have new folders made in",
    en: "Default",
  },
  topIsDefault: {
    about:
      "Beside the vault’s top level in that list, when the settings have new folders made there",
    en: "Top of the vault, default",
  },
  createHere: { about: "Button of that step", en: "Create here" },

  whichFolder: {
    about:
      "Title of the first step: a choice of a folder, or of making one. {title}: the task's title",
    en: "Link “{title}” to which folder?",
  },
  newFolder: {
    about: "First choice in that step: goes on to the second, which makes a folder",
    en: "Create a new folder…",
  },
  existingAbout: {
    about:
      "Under that choice, over the folders there are: a click on one links it at once. {file}: the main note's file name, README.md",
    en: "Existing folders: choosing one links it right away, adding a {file} if it has none",
  },
  next: { about: "Button of that step while “Create a new folder…” is chosen", en: "Next" },
  linkIt: { about: "Button of that step while a folder is chosen: links it", en: "Link" },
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

  readingSettings: {
    about:
      "Why a folder with no main note can’t be linked yet: the settings say what a new one starts from",
    en: "Loading settings…",
  },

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
