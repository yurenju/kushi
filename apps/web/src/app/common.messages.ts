import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What many screens say in the very same sense. A word that means something else somewhere is a message of its own there. */
export const commonMessages = defineMessages("common", {
  cancel: { about: "Button of a dialog: closes it and does nothing", en: "Cancel" },
  close: { about: "Button of a notice or a dialog that only tells something", en: "Close" },
  tryAgain: { about: "Button: does what failed once more", en: "Try again" },
  choose: {
    about: "Button of a dialog that lists folders or notes: takes the one selected",
    en: "Choose",
  },
  change: {
    about: "At the right of a setting that is set, inside its button: opens a dialog",
    en: "Change…",
  },
  withShortcut: {
    about:
      "Tooltip of a button with a keyboard shortcut. {label}: what the button does; {shortcut}: the keys, as “⌘F”",
    en: "{label} ({shortcut})",
  },
});
