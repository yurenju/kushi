import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Notices when saving a note or a canvas (白板) does not go well. */
export const savingMessages = defineMessages("saving", {
  notSaved: {
    about: "Notice, with a button to try again. {name} is the note or canvas",
    en: "“{name}” wasn’t saved.",
  },
  noteTooLarge: {
    about:
      "Notice. <open> opens the note, {name} is its name, {limit} the most a note may take: 1.5 MB",
    en: "“<open>{name}</open>” is over the {limit} limit and wasn’t saved. Delete some of it, and it will be saved.",
  },
  canvasTooLarge: {
    about:
      "Notice. <open> opens the canvas, {name} is its name, {limit} the most a canvas may take: 1.5 MB",
    en: "“<open>{name}</open>” is over the {limit} limit and wasn’t saved. Remove some cards or undo the last changes, and it will be saved.",
  },
  gone: {
    about: "Notice. {name} is the note or canvas",
    en: "“{name}” is no longer where it was. It may have been deleted or moved.",
  },
  putBack: {
    about: "Button of that notice: writes it again where it was, with the changes made here",
    en: "Put it back",
  },
  keptBoth: {
    about:
      "Notice: it was changed here and elsewhere at once. {name} is the note or canvas, {copy} the file made for what was typed here",
    en: "“{name}” was changed elsewhere, and the new version is loaded. Your changes here are in “{copy}”.",
  },
});
