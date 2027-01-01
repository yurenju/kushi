import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The list of vaults, and signing in to a Kushi server on it. */
export const vaultListMessages = defineMessages("vault-list", {
  pickAFolder: {
    about: "First line, with no vault listed yet",
    en: "Choose a folder of Markdown files as your vault.",
  },
  signInFirst: {
    about: "First line, with no vault listed yet, in a browser that cannot open folders",
    en: "Sign in to your Kushi server to open a vault there.",
  },
  cannotOpenFolders: {
    about: "First line, in a browser that cannot open folders, with no server either",
    en: "This browser can’t open folders on this computer. Use Chrome or Edge instead.",
  },
  folders: {
    about: "Heading over the vaults that are folders on this computer",
    en: "Folders on this computer",
  },
  openFolder: {
    about: "Button: opens the system’s folder picker",
    en: "Open a folder on this computer",
  },
  createOnServer: {
    about: "Button: shows a box for the new vault’s name",
    en: "Create a vault on the server…",
  },
  connect: {
    about: "Button: shows a box for the server’s address",
    en: "Connect to a Kushi server",
  },
  signedIn: { about: "At the right of a server’s name, over its vaults", en: "Signed in" },
  noVaults: {
    about: "Under a server’s name. {server} is notes.example.com",
    en: "{server} has no vaults yet.",
  },
  signIn: { about: "Button: leads to the server’s sign-in page", en: "Sign in" },
  more: {
    about: "aria-label of the button ⋯ at the end of a vault’s row, and of its menu",
    en: "More",
  },
  open: { about: "Item of that menu: opens the vault", en: "Open" },
  offlineAccess: {
    about:
      "Item of that menu: opens the dialog that chooses how much of the vault this device keeps",
    en: "Offline access…",
  },
  folderGone: {
    about: "Problem under the buttons. {folder} was a folder on this computer",
    en: "Can’t find the folder “{folder}” on this computer. It may have been deleted or moved.",
  },
  vaultGone: {
    about:
      "Problem under the buttons, and a notice: the vault that was open was deleted, or this device’s sign-in no longer reaches it. {vault} is its name, {server} is notes.example.com",
    en: "“{vault}” is no longer on {server}, or this sign-in can’t open it anymore.",
  },
  vaultGoneUnsent: {
    about:
      "After that sentence, in the notice, when some changes could not be saved: the vault stays open so they can be copied",
    en: "Some changes here couldn’t be sent. Copy them somewhere else before you leave.",
  },
  local: {
    about: "At the right of a vault’s row: it is a folder on this computer, on no server",
    en: "Local mode",
  },
  keepsOpened: {
    about: "At the right of a vault’s row, short: what this device keeps of it",
    en: "Keeps only notes you’ve opened",
  },
  keepsAll: {
    about: "At the right of a vault’s row, short: what this device keeps of it",
    en: "Keeps all notes in the browser",
  },
  syncsToFolder: {
    about: "At the right of a vault’s row, short: what this device keeps of it",
    en: "Syncs to a folder on this computer",
  },
  syncsTo: {
    about:
      "At the right of a vault’s row: this device syncs it to a folder on this computer. {folder} is the folder",
    en: "Syncs to the folder “{folder}”",
  },
  syncsToNow: {
    about:
      "At the right of a vault’s row: this device syncs it to a folder on this computer. {folder} is the folder, last synced within a minute",
    en: "Syncs to the folder “{folder}” · synced just now",
  },
  syncsToMinutes: {
    about:
      "At the right of a vault’s row: this device syncs it to a folder on this computer. {folder} is the folder, last synced {count} minutes ago",
    en: {
      one: "Syncs to the folder “{folder}” · synced {count} minute ago",
      other: "Syncs to the folder “{folder}” · synced {count} minutes ago",
    },
  },
  syncsToHours: {
    about:
      "At the right of a vault’s row: this device syncs it to a folder on this computer. {folder} is the folder, last synced {count} hours ago",
    en: {
      one: "Syncs to the folder “{folder}” · synced {count} hour ago",
      other: "Syncs to the folder “{folder}” · synced {count} hours ago",
    },
  },
  syncsToDays: {
    about:
      "At the right of a vault’s row: this device syncs it to a folder on this computer. {folder} is the folder, last synced {count} days ago",
    en: {
      one: "Syncs to the folder “{folder}” · synced {count} day ago",
      other: "Syncs to the folder “{folder}” · synced {count} days ago",
    },
  },
  address: { about: "Name of the box for the server’s address", en: "Server address" },
  vaultName: { about: "Name of the box for the new vault’s name", en: "Vault name" },
  create: {
    about: "Button beside that box: makes the vault on the server and opens it",
    en: "Create vault",
  },
  notCreated: {
    about: "Problem under that box",
    en: "Couldn’t create this vault. There may already be one with that name.",
  },
  outdatedServer: {
    about: "Problem with the server. {server} is notes.example.com",
    en: "Update your Kushi server: {server} runs an older version than this Kushi.",
  },
  outdatedApp: {
    about: "Problem with the server. {server} is notes.example.com",
    en: "{server} runs a newer version than this Kushi. Reload the page to update Kushi.",
  },
  unreachable: {
    about: "Problem with the server. {server} is notes.example.com",
    en: "Can’t reach the Kushi server {server}.",
  },
  signedOut: {
    about: "Problem with the server. {server} is notes.example.com",
    en: "Sign in again to keep using the vaults on {server}.",
  },
  invalidAddress: {
    about: "Problem under the box for the server’s address",
    en: "This isn’t a server’s address.",
  },
});
