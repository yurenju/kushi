import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Naming a note, another file or a folder, and what could not be made under a name. */
export const namingMessages = defineMessages("naming", {
  newName: { about: "aria-label of the box a file or folder is renamed in", en: "New name" },
  noteName: {
    about: "aria-label of the open note’s name above its text, which can be typed in",
    en: "Note name",
  },
  noteTitle: {
    about:
      "aria-label of the open note’s title above its text, which can be typed in: its property “title”, not the name of its file",
    en: "Note title",
  },
  fileName: {
    about: "aria-label of the open note’s file name, small under its title, which can be typed in",
    en: "File name",
  },
  blank: { about: "Problem under a box a name is typed in", en: "A name can’t be blank." },
  slashes: {
    about: "Problem under a box a name is typed in",
    en: "A name can’t contain “/” or “\\”.",
  },
  backslash: {
    about: "Problem under a box a path is typed in, where / is between folders",
    en: "A name can’t contain “\\”.",
  },
  dot: { about: "Problem under a box a name is typed in", en: "A name can’t start with “.”." },
  takenHere: {
    about: "Problem under a box a name is typed in. {name} is the file or folder that has it",
    en: "This folder already has “{name}”.",
  },
  taken: {
    about:
      "Problem under the box that finds or makes a note. {name} is the note or folder that has the name",
    en: "“{name}” already exists.",
  },
  notMade: {
    about: "Notice. {name} is the note, canvas or folder that was to be made",
    en: "“{name}” wasn’t created.",
  },
  notMadeExists: {
    about: "Notice. {name} is the note or canvas that was to be made",
    en: "“{name}” wasn’t created. A file with that name is already there.",
  },
  notMadeInFile: {
    about: "Notice. {name} is the note or canvas that was to be made",
    en: "“{name}” wasn’t created. There is a file where its folder would go.",
  },
  notMadeFolderGone: {
    about: "Notice. {name} is the folder that was to be made, {above} the one it was to be in",
    en: "“{name}” wasn’t created. “{above}” is no longer where it was.",
  },
  noFreeNoteName: {
    about:
      "Notice. {name} is what new notes are called: the names with a number after it are taken too",
    en: "Every name like “{name}” is taken, so no note was created.",
  },
  noFreeCanvasName: {
    about:
      "Notice. {name} is what new canvases are called: the names with a number after it are taken too",
    en: "Every name like “{name}” is taken, so no canvas was created.",
  },
});
