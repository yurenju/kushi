import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** How much of a vault on a Kushi server this device keeps (離線存取): the dialog that chooses. */
export const offlineAccessMessages = defineMessages("offline-access", {
  question: {
    about: "Title of the dialog. {vault} is the vault’s name",
    en: "How much of “{vault}” should this device keep?",
  },
  opened: {
    about: "A choice of the dialog, also shown in the settings",
    en: "Only notes you’ve opened",
  },
  openedAbout: {
    about: "Under that choice",
    en: "Takes the least space. Offline, only notes and images you’ve opened are there.",
  },
  browser: {
    about: "A choice of the dialog, also shown in the settings",
    en: "Keep all notes in this browser",
  },
  browserAbout: {
    about: "Under that choice",
    en: "Every note opens offline, images only once you’ve seen them. Works on phones too.",
  },
  folder: {
    about: "A choice of the dialog, also shown in the settings",
    en: "Sync to a folder on this computer",
  },
  folderAbout: {
    about: "Under that choice",
    en: "Notes and attachments are files on this computer, for Obsidian and git to open too. Syncs while Kushi is open.",
  },
  folderNote: {
    about: "Small print under that choice",
    en: "Only in Chrome and Edge on a computer.",
  },
  apply: { about: "Button of the dialog", en: "Apply" },
  chooseFolder: {
    about: "The same button for a folder on this computer: opens the system’s folder picker",
    en: "Choose a folder…",
  },
});
