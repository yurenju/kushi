import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Signing this device out of the Kushi server (登出), on the settings page. */
export const signOutMessages = defineMessages("sign-out", {
  name: { about: "Name of a row on the settings page", en: "Sign out" },
  description: {
    about: "Under that name",
    en: "Removes the sign-in from this device, and the notes and attachments kept from the server.",
  },
  importing: {
    about: "Under that name while files are being imported; the button is disabled",
    en: "You can sign out once the import is done.",
  },
  ask: { about: "Button of that row: opens the dialog that confirms", en: "Sign out…" },
  title: {
    about: "Title of the dialog that confirms. {server} is the server’s host, notes.example.com",
    en: "Sign out of {server}?",
  },
  unsentHere: {
    about: "Warning in the dialog: {count} changes in the vault that is open would be lost",
    en: {
      one: "{count} change hasn’t reached the server yet and will be lost if you sign out.",
      other: "{count} changes haven’t reached the server yet and will be lost if you sign out.",
    },
  },
  unsentElsewhere: {
    about: "Warning in the dialog: {count} changes in the server’s other vaults would be lost",
    en: {
      one: "{count} change in other vaults hasn’t reached the server yet and will be lost if you sign out. Open that vault, and it is sent once connected.",
      other:
        "{count} changes in other vaults haven’t reached the server yet and will be lost if you sign out. Open that vault, and they are sent once connected.",
    },
  },
  whatGoes: {
    about: "Text of the dialog",
    en: "This device removes the sign-in, and the notes and attachments kept from the server. Notes on the server are not affected, and you can sign in again later.",
  },
  folderStays: {
    about: "Text of the dialog. {folder} is a folder on this computer that a vault syncs to",
    en: "The files in the folder “{folder}” on this computer stay, but no longer sync with the server.",
  },
  folderStaysUnsent: {
    about:
      "The same, when {count} changes in {folder}, a folder on this computer, have not been sent",
    en: {
      one: "The files in the folder “{folder}” on this computer stay, but no longer sync with the server. {count} change there hasn’t reached the server yet. Sign in again and choose the same folder to send it.",
      other:
        "The files in the folder “{folder}” on this computer stay, but no longer sync with the server. {count} changes there haven’t reached the server yet. Sign in again and choose the same folder to send them.",
    },
  },
  offline: {
    about: "Text of the dialog while the server cannot be reached",
    en: "The server can’t be reached now, so its account page will still list this device. You can revoke it there.",
  },
  confirm: { about: "Button of the dialog: signs out", en: "Sign out" },
  confirmLosing: {
    about: "The same button, red, when changes would be lost",
    en: "Discard changes and sign out",
  },
  leaving: { about: "The same button while it signs out", en: "Signing out…" },
  failed: {
    about: "Notice: the browser refused, and nothing has changed",
    en: "The browser won’t let Kushi remove the notes on this device. You are still signed in.",
  },
});
