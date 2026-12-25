import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What is in a folder: the file tree (目錄樹), a phone’s page of a folder (目錄頁), and the menu of a folder above the open note (目錄的下拉). */
export const folderMessages = defineMessages("folder", {
  tree: {
    about:
      "aria-label of the tree of the vault’s folders and files, and of the menu of its blank space",
    en: "File tree",
  },
  unsynced: {
    about: "aria-label of the triangle beside a file that did not sync",
    en: "Not synced",
  },
  unsyncedWhy: {
    about:
      "Tooltip of that triangle. {reason} is why, as the sync status says it: “120 MB, over the 100 MB limit”",
    en: "Not synced: {reason}",
  },
  gone: {
    about: "Heading of a phone’s page: the address names a folder that is not in the vault",
    en: "Folder not found",
  },
  menu: {
    about: "aria-label of the button ⋯ and its menu, for the folder a phone’s page shows",
    en: "Folder menu",
  },
  folderNamed: {
    about:
      "aria-label of a folder in the list, which looks different from a note. {name} is its name",
    en: "{name}, folder",
  },
  contents: { about: "aria-label of the list of what is in the folder", en: "Folder contents" },
  empty: { about: "In place of what is in the folder: nothing", en: "This folder is empty." },
  caption: {
    about:
      "At the top of the menu of a folder above the open note, over what is in it. {folder} is its name",
    en: "In {folder}",
  },
  captionBack: {
    about:
      "aria-label of the same line where it is a button: {folder} is the folder shown, {parent} the one it leads back to",
    en: "In {folder}, back to {parent}",
  },
  moreFiles: {
    about:
      "Last item of that menu: how many files, notes among them, it leaves out; shows them all",
    en: { one: "{count} more file", other: "{count} more files" },
  },
  moreNotes: {
    about: "The same, when what it leaves out are all notes",
    en: { one: "{count} more note", other: "{count} more notes" },
  },
});
