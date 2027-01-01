import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** What the script in the server's pages shows, most of it in the line at the bottom of the page. */
export const pageScriptMessages = defineMessages("page-script", {
  answered: {
    about:
      "Problem: the server refused and gave no reason. {status} is an HTTP status, such as 500",
    en: "The server answered {status}.",
  },
  failed: {
    about: "Problem: something failed that was not expected. {reason} is the browser's own message",
    en: "Something went wrong: {reason}",
  },
  offline: {
    about: "Problem: a choice was not saved, and is back to what it was",
    en: "The server can’t be reached, so the change wasn’t saved.",
  },
  hasPasskey: {
    about: "Problem: the passkey manager refuses to make a second passkey",
    en: "This passkey manager already has a passkey for this account.",
  },
  unsupported: {
    about: "Problem, as the page opens: the buttons that need a passkey are disabled",
    en: "This browser doesn’t support passkeys. Use a recent version of Chrome, Edge, Safari or Firefox.",
  },
  noSetupCode: {
    about: "Problem, as the page that registers the first passkey opens: its address was cut short",
    en: "This address is missing its setup code. Use the full address you got when you deployed the server.",
  },
  othersSignedOut: {
    about: "Notice once every browser but this one has been signed out of the account page",
    en: "All other browsers are signed out.",
  },
  accountRenamed: {
    about: "Notice once it is done. {name} is the account's new name",
    en: "The account name is now “{name}”.",
  },

  keyRenamed: {
    about: "Notice once an integration key has a new name, {name}",
    en: "The key is now called “{name}”.",
  },
  reachAll: {
    about:
      "Hint in the form for a new integration key, under what it can reach: every vault is ticked, so the choice of a folder or a file is disabled",
    en: "All vaults are selected, so the key reaches everything in each of them. To limit it to a folder or a file, select a single vault.",
  },
  reachMany: {
    about: "The same hint. {count} is how many vaults are ticked, always two or more",
    en: {
      one: "{count} vault is selected, so the key reaches everything in it. To limit it to a folder or a file, select a single vault.",
      other:
        "{count} vaults are selected, so the key reaches everything in them. To limit it to a folder or a file, select a single vault.",
    },
  },
  reachOne: {
    about: "The same hint, when one vault is ticked or none",
    en: "You can limit the key to a folder or a single file only when one vault is selected.",
  },
  folderPath: { about: "aria-label of the field for the folder a key reaches", en: "Folder path" },
  filePath: { about: "aria-label of the field for the file a key reaches", en: "File path" },
  folderExample: { about: "Placeholder of the field for a folder", en: "For example, 00-inbox" },
  fileExample: {
    about: "Placeholder of the field for a file",
    en: "For example, 00-inbox/pebble.md",
  },
  folderHint: {
    about: "Hint under the field for a folder",
    en: "Matching folders in the vault are listed as you type. The key reaches files in the folder at any depth.",
  },
  fileHint: {
    about: "Hint under the field for a file",
    en: "Matching paths in the vault are listed as you type. The file doesn’t have to exist yet. It is created the first time something is appended.",
  },
  noVault: {
    about: "Problem when the form for a new key is sent",
    en: "Select at least one vault.",
  },
  noAbility: {
    about: "Problem when the form for a new key is sent: nothing is ticked under what it can do",
    en: "Select at least one thing the key can do.",
  },
  keyCreated: {
    about: "Heading of the panel that shows a new key once. {name} is the key's name",
    en: "Created “{name}”",
  },
  keyCopied: { about: "Notice once the key is on the clipboard", en: "Key copied." },
});
