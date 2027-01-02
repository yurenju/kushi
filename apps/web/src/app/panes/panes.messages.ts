import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The panes the main area is divided into, side by side, each showing one thing: a note, a canvas, the settings. */
export const panesMessages = defineMessages("panes", {
  region: {
    about:
      "What a screen reader calls one pane of several. {number} counts from the left, {total} is how many there are, {name} is what it shows: a note’s name, or Tasks",
    en: "Pane {number} of {total}: {name}",
  },
  close: {
    about: "Button at the end of a pane’s top bar, an ✕: closes this pane, the note stays",
    en: "Close this pane",
  },
  pageMenu: {
    about:
      "aria-label of the button ⋯ and its menu in the top bar over the tasks, the settings, the activity log, the trash, and a day with no note yet",
    en: "Page menu",
  },
  canvasMenu: {
    about: "aria-label of the button ⋯ and its menu in the top bar over a canvas",
    en: "Canvas menu",
  },
  width: {
    about: "What a screen reader calls the line between two panes, which is dragged to resize them",
    en: "Pane width",
  },
  hidden: {
    about:
      "Button in the top bar: the window is too narrow for {count} of the panes, which are hidden; opens a menu of them",
    en: { one: "{count} more pane", other: "{count} more panes" },
  },
  noRoomForOne: {
    about: "In a menu, under Split right while it is off: why",
    en: "The window is not wide enough for one more pane.",
  },
  noRoom: {
    about: "Notice after trying to open a note beside another",
    en: "The window is not wide enough for one more pane. Close one, or make the window wider.",
  },
});
