import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** A file of Kushi's own in the vault that cannot be read: the settings, or the tasks. */
export const unreadableFileMessages = defineMessages("unreadable-file", {
  settingsNotJson: {
    about: "Problem in place of the settings. {path} is the path of the file with them",
    en: "Can’t read the settings file “{path}”: it isn’t complete JSON. Kushi won’t change it. Fix it, then try again.",
  },
  settingsMalformed: {
    about: "Problem in place of the settings. {path} is the path of the file with them",
    en: "Can’t read the settings file “{path}”: its format is wrong. Kushi won’t change it. Fix it, then try again.",
  },
  settingsMalformedAt: {
    about:
      "Problem in place of the settings. {path} is the path of the file with them, {where} the place in it: dailyNotes.folder",
    en: "Can’t read the settings file “{path}”: its format is wrong ({where}). Kushi won’t change it. Fix it, then try again.",
  },
  tasksNotJson: {
    about: "Problem in place of the tasks. {path} is the path of the file with them",
    en: "Can’t read the tasks file “{path}”: it isn’t complete JSON. Kushi won’t change it. Fix it, then try again.",
  },
  tasksMalformed: {
    about: "Problem in place of the tasks. {path} is the path of the file with them",
    en: "Can’t read the tasks file “{path}”: its format is wrong. Kushi won’t change it. Fix it, then try again.",
  },
  tasksMalformedAt: {
    about:
      "Problem in place of the tasks. {path} is the path of the file with them, {where} the place in it: tasks[3].title",
    en: "Can’t read the tasks file “{path}”: its format is wrong ({where}). Kushi won’t change it. Fix it, then try again.",
  },
});
