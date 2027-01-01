import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The settings page (設定頁); signing out has its own (sign-out.messages.ts). */
export const settingsMessages = defineMessages("settings", {
  title: {
    about: "Heading of the settings page, and its name in the bar at the top",
    en: "Settings",
  },
  goesWithVault: {
    about: "Under the heading of a section: its settings are kept in the vault, not on the device",
    en: "Kept with the vault, so every device has the same.",
  },

  choose: {
    about: "At the right of a setting that is not set yet, inside its button: opens a dialog",
    en: "Choose…",
  },
  notChosen: {
    about: "In place of a folder's path, where none has been chosen",
    en: "Not chosen yet",
  },
  current: {
    about: "Beside a folder or a note in the list to choose from: the one that is set now",
    en: "Current",
  },
  folderGone: {
    about:
      "Problem under a setting: {folder} is the path of the folder set, no longer in the vault",
    en: "Can’t find “{folder}”. It may have been moved or deleted. Choose another folder, or put it back.",
  },
  vaultTop: {
    about: "Name of the vault’s top level, where a folder is set or chosen",
    en: "Top of the vault",
  },
  vaultTopCurrent: {
    about: "Beside the vault’s top level in the list to choose from, when it is the one set now",
    en: "Top of the vault, current",
  },

  dailyNotes: { about: "Heading of a section", en: "Daily notes" },
  dailyFolder: { about: "Name of a setting: the folder of the daily notes", en: "Folder" },
  dailyFolderAbout: {
    about: "Under that name. {example} is a file name, 2026-12-23.md",
    en: "New daily notes go here. Older notes named by date ({example}) are found in it too, however deep.",
  },
  dailyFolderQuestion: {
    about: "Title of the dialog that chooses the folder of the daily notes",
    en: "Which folder are your daily notes in?",
  },
  noDailyNotes: {
    about: "Button under the folder of the daily notes: leaves none set, and nothing is deleted",
    en: "Don’t use daily notes",
  },
  subfolders: { about: "Name of a setting: folders by date inside that folder", en: "Subfolders" },
  subfoldersAbout: {
    about: "Under that name",
    en: "Only for notes made from now on. Notes you already have stay where they are.",
  },
  subfoldersNone: {
    about: "A choice of the setting Subfolders; under it an example path",
    en: "None",
  },
  subfoldersYear: {
    about: "A choice of the setting Subfolders: a folder for each year",
    en: "By year",
  },
  subfoldersMonth: {
    about: "A choice of the setting Subfolders: a folder for each year, in it one for each month",
    en: "By year and month",
  },
  template: { about: "Name of a setting: the note new daily notes start from", en: "Template" },
  templateAbout: {
    about: "Under that name. {placeholder} is {{date}}, as it is typed in the template",
    en: "New notes start as a copy of this note, with {placeholder} replaced by the day’s date.",
  },
  templateQuestion: {
    about: "Title of the dialog that chooses the template of the daily notes",
    en: "Which note do new daily notes start from?",
  },
  noTemplateSet: {
    about: "In place of the template’s name, where none is set",
    en: "No template, start blank",
  },
  noTemplate: {
    about: "Button under the template: leaves none set, and the note stays",
    en: "Don’t use a template",
  },
  templateGone: {
    about: "Problem under the template: {note} is the path of the note set, no longer in the vault",
    en: "Can’t find “{note}”. It may have been moved or deleted. New notes will start blank. Choose another note, or put it back.",
  },
  todayIsAt: {
    about: "Last line of the section: {path} is where today’s daily note is, in bold",
    en: "Today’s note is at {path}",
  },
  todayWillBeAt: {
    about: "Last line of the section: {path} is where today’s daily note would be made, in bold",
    en: "Today’s note will be at {path}",
  },

  taskFolders: {
    about: "Heading of a section: the folders linked to tasks, one for each",
    en: "Task folders",
  },
  taskFolder: { about: "Name of a setting: where those folders are made", en: "Location" },
  taskFolderAbout: {
    about: "Under that name",
    en: "Folders made for a task go here. Folders already linked stay where they are.",
  },
  taskFolderQuestion: {
    about: "Title of the dialog that chooses where the folders of tasks go",
    en: "Where do task folders go?",
  },
  noTaskFolder: {
    about: "Button under where the folders of tasks go: leaves nowhere set",
    en: "Don’t set a location",
  },
  mainNoteTemplate: {
    about:
      "Name of a setting: the note new main notes start from; a main note is the README.md in a task’s folder",
    en: "Main note template",
  },
  mainNoteTemplateAbout: {
    about: "Under that name. {placeholder} is {{date}}, as it is typed in the template",
    en: "New main notes start as a copy of this note, with {placeholder} replaced by the date they are made.",
  },
  mainNoteTemplateQuestion: {
    about: "Title of the dialog that chooses the template of main notes",
    en: "Which note do new main notes start from?",
  },

  images: { about: "Heading of a section: how images are stored in the vault", en: "Images" },
  maxEdge: {
    about: "Name of a setting: how large an image is at most once it is converted to WebP",
    en: "Size when converted to WebP",
  },
  maxEdgeAbout: {
    about: "Under that name",
    en: "An image whose longer side is over this is scaled down. Smaller ones aren’t enlarged.",
  },
  edgePixels: {
    about:
      "A choice of that setting: the most pixels on the longer side. {pixels} is a number, as 2560",
    en: "{pixels} px",
  },
  edgeForWeb: { about: "Under the choice 1600 px", en: "Enough for most web pages" },
  edgeSuggested: {
    about: "Under the choice 2560 px, the one used unless another is chosen",
    en: "Recommended; sharp on large screens too",
  },
  edgeFor4K: { about: "Under the choice 3840 px", en: "For 4K screens" },
  edgeOwn: {
    about: "A choice of that setting, right before a box to type a number of pixels in",
    en: "Custom",
  },
  edgeOwnBox: {
    about: "Name of that box, for screen readers",
    en: "Longest side in pixels",
  },
  edgeUnit: { about: "Right after that box: pixels", en: "px" },
  edgeWrong: {
    about: "Problem under that box. {least} and {most} are numbers, 320 and 16383",
    en: "Enter a whole number from {least} to {most}.",
  },
  edgeOriginal: { about: "A choice of that setting: the size stays", en: "Don’t scale down" },
  edgeOriginalAbout: { about: "Under that choice", en: "Only the format changes" },

  dayViews: {
    about:
      "Heading of a section: how a day, a week and a month are shown, the three ways to look at the days",
    en: "Day, week, and month",
  },
  weekStart: {
    about: "Name of a setting: the first day of a week; beside it the choices Sunday and Monday",
    en: "Weeks start on",
  },
  weekFromSunday: { about: "A choice of the setting Weeks start on", en: "Sunday" },
  weekFromMonday: { about: "A choice of the setting Weeks start on", en: "Monday" },

  thisDevice: { about: "Heading of a section", en: "This device" },
  thisDeviceAbout: { about: "Under that heading", en: "Only for this device. Not synced." },
  theme: { about: "Name of a setting: light or dark", en: "Appearance" },
  themeSystem: {
    about: "A choice of the setting Appearance, beside Light and Dark; short, on one line",
    en: "System",
  },
  themeLight: { about: "A choice of the setting Appearance", en: "Light" },
  themeDark: { about: "A choice of the setting Appearance", en: "Dark" },
  pointing: {
    about:
      "Name of a setting: what the person mostly uses this device with, a finger or a mouse. Buttons and text take their size from it",
    en: "Input",
  },
  pointingAbout: {
    about: "Under that name. “Automatic” is the first choice, as it is written there",
    en: "Buttons and text are larger for touch. “Automatic” goes by what the browser says, which may be touch even with a mouse connected to a touchscreen.",
  },
  pointingAuto: {
    about: "A choice of the setting Input, beside Touch and Mouse; short, on one line",
    en: "Automatic",
  },
  pointingTouch: { about: "A choice of the setting Input: a finger on the screen", en: "Touch" },
  pointingMouse: { about: "A choice of the setting Input", en: "Mouse" },
  offlineAccess: {
    about: "Name of a setting: how much of the vault is kept on the device",
    en: "Offline access",
  },
  offlineAccessAbout: {
    about: "Under that name. {vault} is the vault’s name",
    en: "How much of “{vault}” this device keeps.",
  },

  server: { about: "Heading of a section: the Kushi server the vault is on", en: "Kushi server" },
  account: { about: "Name of a row: the account on the Kushi server", en: "Account" },
  accountAbout: {
    about: "Under that name",
    en: "Your name, passkeys, authorized apps and integration keys are managed on the server’s own page.",
  },
  openAccount: {
    about: "Link to the server’s account page, in a new tab",
    en: "Open the account page",
  },

  about: { about: "Heading of the last section, with the app’s version", en: "About" },
  version: { about: "Name of a row: the version of Kushi", en: "Version" },

  notSaved: {
    about: "Notice: a setting kept with the vault could not be written, and is as it was",
    en: "The setting wasn’t saved.",
  },
  readFailed: {
    about: "Problem in place of the settings kept with the vault: the vault cannot be read now",
    en: "Can’t read the settings.",
  },
  newer: {
    about:
      "Problem in place of the settings kept with the vault: their file is of a later version of Kushi",
    en: "A newer version of Kushi saved these settings. This version can’t use them and won’t change them. Update Kushi to use them.",
  },
});
