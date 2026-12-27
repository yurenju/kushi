import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What is always at hand around the page: the sidebar (側欄) and, on a phone, the bar at the top. */
export const sidebarMessages = defineMessages("sidebar", {
  label: { about: "aria-label of the button that opens and closes the sidebar", en: "Sidebar" },
  width: { about: "aria-label of the sidebar’s edge, which can be dragged", en: "Sidebar width" },
  search: {
    about:
      "Button: opens the box that finds a note by its name; on a phone the aria-label of an icon",
    en: "Search",
  },
  today: {
    about: "Link: opens today’s daily note; on a phone the aria-label of an icon",
    en: "Today",
  },
  tasks: {
    about: "Link: opens the page with all tasks; on a phone the aria-label of an icon",
    en: "Tasks",
  },
  newNote: {
    about:
      "Button: makes an empty note and opens it; on a phone the aria-label of a round button +",
    en: "New note",
  },
  browseTree: {
    about: "Button under the list of notes: shows the tree of folders in its place",
    en: "Browse folders…",
  },
  browse: {
    about: "aria-label of an icon on a phone: opens the page with the vault’s folders",
    en: "Browse folders",
  },
  recent: {
    about: "Button above the tree of folders: shows the list of notes, last modified first, again",
    en: "Recently modified",
  },
  backToList: {
    about: "aria-label of the arrow at the top left on a phone: leads to the list of notes",
    en: "Back to the list",
  },
  back: {
    about:
      "aria-label of the arrow at the top left of a task's page on a phone: leads back to the page the task was opened from",
    en: "Back",
  },
  upOneFolder: {
    about: "aria-label of the arrow at the top left on a phone: leads to the folder this one is in",
    en: "Up one folder",
  },
  vaultMenu: { about: "aria-label of the menu of the whole vault, on a phone", en: "Vault menu" },
  noteMenu: {
    about: "aria-label of the button ⋯ and its menu, for the open note",
    en: "Note menu",
  },
});
