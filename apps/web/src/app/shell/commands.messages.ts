import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What the command palette calls each command, by its name in the registry (`@kushi/core/core/keyboard`): people find a command by these words. Ends in … when it asks for more first. */
export const commandMessages = defineMessages("commands", {
  toggleSidebar: { about: "Command: opens or closes the sidebar", en: "Toggle sidebar" },
  quickSwitcher: {
    about: "Command: opens the box that finds a note by its name",
    en: "Quick switcher…",
  },
  commandPalette: {
    about: "Command: opens the box that lists these commands",
    en: "Command palette",
  },
  newNote: { about: "Command: makes an empty note and opens it", en: "New note" },
  newCanvas: { about: "Command: makes an empty canvas and opens it", en: "New canvas" },
  newTask: { about: "Command: opens a box to type a new task in", en: "New task" },
  today: { about: "Command: opens today’s daily note", en: "Today" },
  tasks: { about: "Command: opens the page with all tasks", en: "Tasks" },
  week: { about: "Command: opens the week it is now, each day with its tasks", en: "Week" },
  month: { about: "Command: opens the month it is now, each day with its tasks", en: "Month" },
  browseFolders: {
    about: "Command, only on a phone: opens the page with the vault’s folders",
    en: "Browse folders",
  },
  offlineAccess: {
    about: "Command: opens the dialog that chooses how much of the vault this device keeps",
    en: "Offline access…",
  },
  activityLog: {
    about: "Command: opens the page that lists what was changed in the vault, and by whom",
    en: "Activity log",
  },
  trash: {
    about: "Command: opens the page with the files deleted from the vault, which can be restored",
    en: "Trash",
  },
  switchVault: { about: "Command: shows the list of vaults", en: "Switch vault…" },
  markProblem: {
    about:
      "Command: opens the dialog that marks in the diagnostic log that something went wrong just now",
    en: "Mark a problem…",
  },
  settings: { about: "Command: opens the settings page", en: "Settings" },
  toggleTheme: {
    about: "Command: switches between the dark and the light appearance",
    en: "Dark mode",
  },
  version: {
    about: "Command: shows the version of Kushi, and looks for a newer one",
    en: "Version",
  },
  showInFileTree: {
    about:
      "Command: opens the sidebar on the file tree, and goes to the row of the open note or canvas there",
    en: "Show in file tree",
  },
  renameNote: { about: "Command: renames the open note", en: "Rename" },
  editNoteTitle: {
    about: "Command: edits the title of the open note, its property “title”, where it shows",
    en: "Edit title",
  },
  renameNoteFile: {
    about:
      "Command: renames the file of the open note, which goes by its title: edits the file name under that",
    en: "Rename file…",
  },
  moveNote: { about: "Command: asks for the folder to move the open note to", en: "Move to…" },
  changeHistory: {
    about: "Command: opens the page that shows what each time of writing changed in the open note",
    en: "Change history",
  },
  deleteNote: { about: "Command, red in a menu: asks, then deletes the open note", en: "Delete" },
  publishNote: {
    about: "Command: shows what would be public, then puts the open note on the person’s own site",
    en: "Publish…",
  },
  updateArticle: {
    about:
      "Command, for a note that is published: shows what would be public, then puts the note as it is now in place of the article on the person’s own site",
    en: "Update the article on the website…",
  },
  unpublishArticle: {
    about:
      "Command, for a note that is published: asks, then takes its article off the person’s own site",
    en: "Unpublish…",
  },
  foldAll: {
    about:
      "Command: hides what is under every heading of the open note, smaller headings’ too; lists and embedded notes stay as they are",
    en: "Fold all",
  },
  unfoldAll: {
    about:
      "Command: shows again all that was hidden under headings and list items of the open note",
    en: "Unfold all",
  },
  foldSection: {
    about:
      "Command: hides what is under the heading or list item the caret is in, or what is shown of the note embedded on its line, or shows it again",
    en: "Fold or unfold this section",
  },
  repeatedWords: {
    about:
      "Command: marks in colour the words that are used more than once in the open note, and lists them beside it; run again, it takes that away",
    en: "Mark repeated words",
  },
  lineTask: {
    about:
      "Command: makes a task of the checkbox the caret is on, or changes the day of the task there",
    en: "Make a task or reschedule…",
  },
  splitRight: {
    about: "Command: opens what this pane shows a second time, in a new pane on its right",
    en: "Split right",
  },
  nextPane: {
    about: "Command: goes to the pane on the right; from the last one to the first",
    en: "Go to the next pane",
  },
  previousPane: {
    about: "Command: goes to the pane on the left; from the first one to the last",
    en: "Go to the previous pane",
  },
  closePane: {
    about: "Command: closes the pane in use; the note in it stays in the vault",
    en: "Close this pane",
  },
  findCard: {
    about: "Command, only on a canvas: opens a box to find a card by its name",
    en: "Canvas: find a card…",
  },
  addNote: {
    about: "Command, only on a canvas: asks for a note to put on it",
    en: "Canvas: add a note…",
  },
  addTextCard: {
    about: "Command, only on a canvas: puts an empty card of text on it",
    en: "Canvas: new text card",
  },
  addGroup: {
    about: "Command, only on a canvas: puts an empty group on it, a frame around cards",
    en: "Canvas: new group",
  },
  connectSelected: {
    about: "Command, only on a canvas: draws a line between the two cards selected",
    en: "Canvas: connect the two selected cards",
  },
  groupSelected: {
    about: "Command, only on a canvas: puts a group around what is selected",
    en: "Canvas: group the selection",
  },
  selectionMenu: {
    about: "Command, only on a canvas: opens the menu of what is selected",
    en: "Canvas: open the menu of the selection",
  },
  print: { about: "Command: prints the open page", en: "Print…" },
  showShortcuts: { about: "Command: lists the keyboard shortcuts", en: "Keyboard shortcuts" },
  undo: { about: "Command: takes the last change back", en: "Undo" },
  redo: { about: "Command: makes the change taken back again", en: "Redo" },
  selectAll: {
    about: "Command: selects everything in the note or on the canvas",
    en: "Select all",
  },
  renameEntry: {
    about:
      "Command, only in the file tree and the note list: renames the file or folder with the focus",
    en: "Sidebar: rename",
  },
  deleteEntry: {
    about:
      "Command, only in the file tree and the note list: deletes the file or folder with the focus",
    en: "Sidebar: delete",
  },
  removeFromCanvas: {
    about: "Command, only on a canvas: takes what is selected off it; the notes stay in the vault",
    en: "Canvas: remove from the canvas",
  },
  zoomIn: { about: "Command, only on a canvas", en: "Canvas: zoom in" },
  zoomOut: { about: "Command, only on a canvas", en: "Canvas: zoom out" },
  zoomToFit: {
    about: "Command, only on a canvas: zooms so that all of it is in sight",
    en: "Canvas: show all",
  },
});
