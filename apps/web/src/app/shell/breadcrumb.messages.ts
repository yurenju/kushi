import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Where the open page is, in the bar at the top: the folders above a note, or the page’s name. */
export const breadcrumbMessages = defineMessages("breadcrumb", {
  label: { about: "aria-label of the folders above the open note", en: "Breadcrumb" },
  openMenu: {
    about: "aria-label of the button of a folder above the open note. {folder} is its name",
    en: "Open the menu of “{folder}”",
  },
  menu: {
    about: "aria-label of the menu that button opens, on a phone. {folder} is the folder’s name",
    en: "Menu of “{folder}”",
  },
  activity: {
    about: "Name of the page that lists what was changed in the vault, and by whom",
    en: "Activity log",
  },
  history: {
    about: "Name of the page that shows what each time of writing changed in one note",
    en: "Change history",
  },
  trash: {
    about: "Name of the page with the files deleted from the vault, which can be restored",
    en: "Trash",
  },
  week: { about: "Name of the page with the seven days of a week and their tasks", en: "Week" },
  month: { about: "Name of the page with the days of a month and their tasks", en: "Month" },
  tasks: { about: "Name of the page with all tasks", en: "Tasks" },
});
