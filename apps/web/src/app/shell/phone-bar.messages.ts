import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The round bar of buttons at the bottom of a phone (底部按鈕), each an icon with a word under it: a fifth of the width, so one short word. */
export const phoneBarMessages = defineMessages("phone-bar", {
  label: { about: "What a screen reader calls the bar of buttons", en: "Main buttons" },
  findCard: {
    about: "Button, on a canvas: opens a box to find a card by its name",
    en: "Find card",
  },
  add: {
    about: "Button: makes a new note, or on a page of tasks a new task; its icon is a +",
    en: "New",
  },
  edit: {
    about:
      "Button, on a note opened on a phone to be read: begins writing in it, bringing the keyboard",
    en: "Edit",
  },
  writing: {
    about: "At the top of a phone while a note is being written in, beside the button Done",
    en: "Editing",
  },
  done: {
    about: "Button at the top of a phone: writing is over, back to reading; all is saved already",
    en: "Done",
  },
  more: {
    about:
      "Button, and the aria-label of what it opens: everything else that can be done on this page, and where else to go",
    en: "More",
  },
  goTo: {
    about: "Heading in what More opens, over the pages that can be gone to: Tasks, Week, Settings",
    en: "Go to",
  },
});
