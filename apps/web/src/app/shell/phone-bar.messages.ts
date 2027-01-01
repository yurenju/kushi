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
  outline: {
    about:
      "Button, on a note on a phone, and the aria-label of what it opens: the note's headings, to go to one",
    en: "Outline",
  },
  noHeadings: {
    about: "In what Outline opens, for a note without any heading",
    en: "This note has no headings",
  },
  untitledHeading: {
    about: "In what Outline opens, for a heading with no text, only its # marks",
    en: "Empty heading",
  },
  edit: {
    about:
      "Button, on a note opened on a phone to be read: begins writing in it, bringing the keyboard",
    en: "Edit",
  },
  nothingToEdit: {
    about:
      "Notice, after a tap on Edit, off for now: the page has no text, or it cannot be changed yet",
    en: "There is no text to edit here right now",
  },
  noCards: {
    about: "Notice, after a tap on Find card, off for now: the canvas has no cards",
    en: "There are no cards to find",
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
