import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of a canvas: its page, what lies on it, and what can be done there. */
export const canvasMessages = defineMessages("canvas", {
  notFound: {
    about: "Heading of the page when the canvas at its address is not in the vault",
    en: "Can’t find the canvas",
  },
  notOpened: {
    about: "Heading of the page when the canvas could not be read",
    en: "Can’t open this canvas.",
  },
  notOpenedOffline: {
    about: "Under that heading, while offline",
    en: "Offline, only canvases you’ve viewed on this device can be opened.",
  },
  notUnderstood: {
    about: "Heading of the page when the file is there but is no canvas Kushi can read",
    en: "Can’t read this canvas.",
  },
  notUnderstoodWhy: {
    about: "Under that heading",
    en: "The file may be damaged, or saved in a format Kushi doesn’t know yet. Kushi hasn’t changed the file.",
  },
  tooLargeToEdit: {
    about: "Note at the bottom of a canvas that is only shown. {limit}: a size, as “1.5 MB”",
    en: "This canvas is over the {limit} limit, so it can be viewed but not edited.",
  },
  label: {
    about: "aria-label of the area a canvas is shown in. {name}: the canvas's name",
    en: "Canvas “{name}”",
  },
  empty: {
    about: "In the middle of a canvas with nothing on it",
    en: "Nothing on this canvas yet.",
  },
  notUndone: {
    about: "Notice when undo has nothing to go back to",
    en: "This canvas was changed elsewhere, so your earlier changes can’t be undone anymore.",
  },

  zoomBar: { about: "aria-label of the buttons that zoom, at the bottom of a canvas", en: "Zoom" },
  zoomLevel: {
    about: "aria-label of the zoom level, a percentage, between those buttons",
    en: "Zoom level",
  },
  zoomIn: { about: "aria-label and tooltip of the + button of a canvas", en: "Zoom in" },
  zoomOut: { about: "aria-label and tooltip of the − button of a canvas", en: "Zoom out" },
  zoomToFit: {
    about:
      "Button of a canvas, its aria-label and its tooltip: zooms so that all that is on it is in sight",
    en: "Show all",
  },
  withShortcut: {
    about:
      "Tooltip of a button with a keyboard shortcut. {label}: what the button does; {shortcut}: the keys, as “⌘F”",
    en: "{label} ({shortcut})",
  },

  addTo: {
    about:
      "Name and tooltip of the button in the top bar that opens a menu of what can be put on the canvas",
    en: "Add to canvas",
  },
  add: { about: "The text of that button, after a plus sign", en: "Add" },
  addNote: {
    about: "aria-label of the panel that finds a note to put on the canvas, and of its box",
    en: "Add a note",
  },
  addNoteHint: { about: "Placeholder of that box", en: "Which note or image?" },
  addNoteList: { about: "aria-label of the list under that box", en: "Notes and files" },
  alreadyOn: {
    about: "Beside a note in that list that has a card on this canvas",
    en: "On this canvas",
  },
  listing: { about: "Under that box while the files are being listed", en: "Listing files…" },
  noNoteFound: {
    about: "Under that box when nothing has the name typed",
    en: "No matching notes or files",
  },

  find: {
    about:
      "aria-label and tooltip of the magnifier in the top bar, and aria-label of the panel it opens and of its box: finds a card or a group on the canvas by name",
    en: "Find a card",
  },
  findHint: { about: "Placeholder of that box", en: "Name of a note, file, or group" },
  findList: { about: "aria-label of the list under that box", en: "Cards and groups found" },
  noCardFound: {
    about: "Under that box when nothing has the name typed",
    en: "No matching cards. Only the names of notes, files, and groups are searched, not what’s in them.",
  },
  moreFound: {
    about: "Under the list when more were found than it shows. count: how many more",
    en: {
      one: "{count} more match. Type more to narrow it down.",
      other: "{count} more match. Type more to narrow it down.",
    },
  },
  nthCard: {
    about:
      "In that list, to tell cards of the same name and place apart. {number}: which it is, counted from the top",
    en: "Card {number}",
  },
  nthGroup: {
    about:
      "In that list, to tell groups of the same name apart, after the word “Group”. {number}: which it is, counted from the top",
    en: "No. {number}",
  },

  card: { about: "aria-label of the menu of the cards selected", en: "Card" },
  group: {
    about:
      "aria-label of the menu of the groups selected, and in the find panel, beside a group's name: that it is one",
    en: "Group",
  },
  connection: {
    about: "aria-label of the menu of the lines selected that connect cards",
    en: "Connection",
  },
  canvas: {
    about: "aria-label of the menu of the canvas itself, where nothing is selected",
    en: "Canvas",
  },
  blankCard: { about: "aria-label of a card with no text in it", en: "Blank card" },
  unnamedGroup: { about: "aria-label of a group with no name", en: "Unnamed group" },
  connects: {
    about: "aria-label of a line between two cards. {from} and {to}: the names of the cards",
    en: "Connection from “{from}” to “{to}”",
  },
  connectsWithText: {
    about:
      "aria-label of a line between two cards that has a text on it. {from} and {to}: the names of the cards; {text}: the text",
    en: "Connection from “{from}” to “{to}”: {text}",
  },
  selected: {
    about: "aria-description of a card, a group or a line that is selected",
    en: "Selected",
  },
  cardText: { about: "aria-label of the box the text of a card is written in", en: "Card text" },
  groupName: {
    about: "aria-label and placeholder of the box the name of a group is written in",
    en: "Group name",
  },
  connectionText: {
    about: "aria-label and placeholder of the box the text on a line is written in",
    en: "Connection text",
  },

  fileMissing: { about: "On a card whose file is not in the vault", en: "Can’t find this file" },
  imageOffline: {
    about: "On the card of an image that is not on this device",
    en: "This image can’t be shown offline.",
  },
  imageFailed: {
    about: "On the card of an image that could not be read",
    en: "Can’t show this image.",
  },
  noteFailed: {
    about: "On the card of a note that could not be read",
    en: "Can’t show this note.",
  },

  toolbar: { about: "aria-label of the toolbar above what is selected", en: "Selection" },
  open: {
    about: "Button and menu item: opens what the selected card shows, a note or a web page",
    en: "Open",
  },
  write: { about: "Button and menu item: writes in the selected card", en: "Edit" },
  rename: { about: "Button and menu item: writes the name of the selected group", en: "Rename" },
  editText: {
    about: "Button and menu item: writes the text on the selected line",
    en: "Edit text",
  },
  connect: {
    about: "Button and menu item: draws a line between the two selected cards",
    en: "Connect",
  },
  makeGroup: {
    about: "Button and menu item: puts a group around the selected cards",
    en: "Make a group",
  },
  startHere: {
    about:
      "Button and menu item, for a line and a card selected together: the line starts at that card from now on",
    en: "Start here",
  },
  endHere: {
    about:
      "Button and menu item, for a line and a card selected together: the line ends at that card from now on",
    en: "End here",
  },
  selectConnection: {
    about: "Menu item of a card: selects a line from or to it",
    en: "Select a connection",
  },
  remove: {
    about: "Button and menu item: takes what is selected off the canvas; the files stay",
    en: "Remove from canvas",
  },

  color: {
    about: "aria-label of the buttons that choose the colour of what is selected",
    en: "Color",
  },
  noColor: {
    about: "One of those buttons, its aria-label and tooltip, and a menu item",
    en: "No color",
  },
  red: { about: "As “No color”", en: "Red" },
  orange: { about: "As “No color”", en: "Orange" },
  yellow: { about: "As “No color”", en: "Yellow" },
  green: { about: "As “No color”", en: "Green" },
  cyan: { about: "As “No color”", en: "Cyan" },
  purple: { about: "As “No color”", en: "Purple" },
  ownColor: {
    about: "As “No color”: a colour of its own that another app gave it",
    en: "Custom color",
  },
  arrows: {
    about: "aria-label of the buttons that choose the arrows of the selected line",
    en: "Arrows",
  },
  noArrows: {
    about:
      "One of those buttons, its aria-label and tooltip, and a menu item: the line has no arrow",
    en: "No arrows",
  },
  oneArrow: { about: "As “No arrows”: an arrow at the end only", en: "One-way arrow" },
  bothArrows: { about: "As “No arrows”: an arrow at both ends", en: "Two-way arrow" },

  pastedImage: {
    about:
      "Where images being stored come from, in the progress of an import. {name}: the first image's file name",
    en: "“{name}”",
  },
  pasteTooLarge: {
    about: "Notice. {limit}: a size, as “100 MB”",
    en: "The image is over the {limit} limit and wasn’t pasted.",
  },
  pasteExcluded: {
    about: "Notice when the vault's settings leave out images in the canvas's folder",
    en: "This vault excludes images in this location, so nothing was pasted.",
  },
  pasteOffline: {
    about: "Notice",
    en: "You’re offline, so the image couldn’t be saved to the vault and wasn’t pasted. Paste it again once you’re connected.",
  },
  pasteFailed: {
    about: "Notice",
    en: "The image couldn’t be saved to the vault and wasn’t pasted.",
  },
  pasteNoRoom: {
    about: "Notice. {limit}: a size, as “1.5 MB”",
    en: "This canvas is over the {limit} limit, so nothing was pasted. Remove some cards or undo your last changes, then paste again.",
  },
  pasteNotPlaced: {
    about: "Notice over the names of the images stored, when the canvas was closed meanwhile",
    en: "The pasted images were saved to the vault but not put on the canvas:",
  },
});
