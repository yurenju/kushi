import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The menu of a file or a folder, in the file tree and on a phone’s page of a folder, and why some of it is off. */
export const entryMenuMessages = defineMessages("entry-menu", {
  folder: { about: "aria-label of the menu of a folder", en: "Folder" },
  file: { about: "aria-label of the menu of a file", en: "File" },
  newNote: { about: "Menu item: makes an empty note in the folder and opens it", en: "New note" },
  newCanvas: {
    about: "Menu item: makes an empty canvas in the folder and opens it",
    en: "New canvas",
  },
  newFolder: {
    about: "Menu item: makes a folder in the folder, its name to be typed",
    en: "New folder",
  },
  rename: { about: "Menu item", en: "Rename" },
  editTitle: {
    about:
      "Menu item of a note in the note list that goes by its property “title”: edits that in its row",
    en: "Edit title",
  },
  renameFile: {
    about:
      "Menu item of a note in the note list that goes by its title: renames its file in its row",
    en: "Rename file…",
  },
  move: { about: "Menu item: asks for the folder to move it to", en: "Move to…" },
  delete: { about: "Menu item, red: asks before it deletes", en: "Delete" },
  offline: {
    about: "Small print at the end of a menu, why Rename and Move to… are off",
    en: "Can’t rename while offline",
  },
  firstSync: {
    about:
      "Small print at the end of a menu, why Rename and Move to… are off: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t rename until the sync is done",
  },
  unsynced: {
    about: "Small print at the end of a file’s menu, why Rename and Move to… are off",
    en: "Can’t rename: this file isn’t synced",
  },
  unsyncedInside: {
    about: "Small print at the end of a folder’s menu, why Rename and Move to… are off",
    en: "Can’t rename: some files in it aren’t synced",
  },
  underWay: {
    about:
      "Small print at the end of a menu, why Rename and Move to… are off: what the menu is of is being renamed or moved right now",
    en: "Still being renamed or moved",
  },
  underWaySaid: {
    about: "The same as a sentence, in a notice",
    en: "It’s still being renamed or moved.",
  },
  offlineSaid: {
    about: "The same as a sentence, in a notice and in the sync status’s details",
    en: "Can’t rename while offline.",
  },
  firstSyncSaid: {
    about:
      "The same as a sentence, in a notice: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t rename until the sync is done.",
  },
  unsyncedSaid: {
    about: "The same as a sentence, in a notice about a file",
    en: "Can’t rename: this file isn’t synced.",
  },
  unsyncedInsideSaid: {
    about: "The same as a sentence, in a notice about a folder",
    en: "Can’t rename: some files in it aren’t synced.",
  },
});
