import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What a menu or a button calls a command where that is not its title in the command palette (commands.messages.ts): on a canvas (白板) there is no need to say so again. */
export const commandMenuMessages = defineMessages("command-menu", {
  settings: { about: "Item of the vault menu: opens the settings page", en: "Settings…" },
  addNote: { about: "Item of a canvas’s menu: asks for a note to put on it", en: "Add a note…" },
  addTextCard: {
    about: "Item of a canvas’s menu: puts an empty card of text on it",
    en: "New text card",
  },
  addGroup: {
    about: "Item of a canvas’s menu: puts an empty group on it, a frame around cards",
    en: "New group",
  },
  connectSelected: {
    about: "Button and menu item for two selected cards of a canvas: draws a line between them",
    en: "Connect",
  },
  groupSelected: {
    about: "Button and menu item for what is selected on a canvas: puts a group around it",
    en: "Group",
  },
  zoomIn: { about: "aria-label and tooltip of a canvas’s button +", en: "Zoom in" },
  zoomOut: { about: "aria-label and tooltip of a canvas’s button −", en: "Zoom out" },
  zoomToFit: {
    about: "aria-label and tooltip of a canvas’s button that zooms so that all of it is in sight",
    en: "Show everything",
  },
});
