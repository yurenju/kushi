import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Integration keys on the account page: the list, the form that makes one, and what a key is, in words. */
export const integrationKeysMessages = defineMessages("integration-keys", {
  separator: {
    about: 'Between the names in a list that has no "and": vaults, or what a key can do',
    en: ", ",
  },
  deletedVault: {
    about: "In place of a vault's name: a key was for a vault that has been deleted",
    en: "Deleted vault",
  },
  allVaults: { about: "What a key reaches: every vault of the account", en: "All vaults" },
  wholeVaults: {
    about: "What a key reaches. {vaults} is the name of a vault, or several",
    en: "{vaults} · Whole vault",
  },
  appendOnly: {
    about: "What a key can do: only add text to notes, not even read",
    en: "Append only",
  },
  read: { about: "What a key can do, in a list with the others", en: "Read" },
  append: {
    about: "What a key can do, in a list with the others: add text to notes",
    en: "Append",
  },
  write: {
    about: "What a key can do, in a list with the others: overwrite, create and delete",
    en: "Write",
  },
  never: { about: "When a key stops working by itself", en: "Never expires" },
  expires: {
    about: "When a key stops working by itself. {day} is the last day it works",
    en: "Expires {day}",
  },
  expired: {
    about: "Warning under a key. {day} is the last day it worked",
    en: "Expired {day}. This key no longer works.",
  },
  folderGone: {
    about: "Warning under a key that reaches a folder",
    en: "This folder is gone, so the key can’t reach any files.",
  },
  fileNotYet: {
    about: "Under a key that reaches one file and may append or write",
    en: "This file doesn’t exist yet. It is created the first time something is appended or written.",
  },
  fileGone: {
    about: "Warning under a key that may only read one file",
    en: "This file is gone, so the key can’t reach any files.",
  },
  used: {
    about:
      "Under a key. {created} and {used} are dates with times: when it was made, and last used",
    en: "Created {created} · Last used {used}",
  },
  notUsed: {
    about: "Under a key. {created} is a date with a time",
    en: "Created {created} · Not used yet",
  },
  newName: { about: "aria-label of the field that opens in place of a key's name", en: "New name" },
  save: { about: "Button beside that field: saves the name", en: "Save" },
  cancel: { about: "Button beside that field: closes it, and the name stays", en: "Cancel" },
  rename: { about: "Button at the right of a key: its name becomes a field", en: "Rename" },
  revoke: { about: "Button at the right of a key: it stops working at once", en: "Revoke" },

  title: { about: "Heading of the section", en: "Integration keys" },
  about: {
    about: "Under that heading",
    en: "For webhooks, automations and other services that can’t sign in. Each key reaches only what you choose, does only what you select, and can be revoked at any time. After you create one, you can only change its name. To change what it reaches, what it can do or when it expires, revoke it and create another.",
  },
  createTitle: { about: "Title of the form for a new key", en: "Create an integration key" },
  name: { about: "Label of a field of the form: the key's name", en: "Name" },
  nameExample: { about: "Placeholder of that field", en: "For example, Pebble relay" },
  vaults: { about: "Heading of the first choices of the form: the vaults, to tick", en: "Vaults" },
  everyVault: { about: "The last of those choices", en: "All vaults, including ones added later" },
  reach: {
    about: "Heading of the next choices: how much of the vault the key reaches",
    en: "Reach",
  },
  reachVault: { about: "The first of them", en: "The whole vault" },
  reachFolder: {
    about: "The second: a field for the folder opens under it",
    en: "A folder and the files in it",
  },
  reachFile: { about: "The third: a field for the file opens under it", en: "A single file" },
  abilities: { about: "Heading of the next choices, to tick", en: "What it can do" },
  abilityRead: { about: "The first of them", en: "Read" },
  abilityAppend: {
    about: "The second: adds text to a note, under one of its headings",
    en: "Append under a heading",
  },
  abilityWrite: { about: "The third", en: "Write (overwrite, create, delete)" },
  expiry: { about: "Heading of the last choices", en: "Expiration" },
  expiryNever: { about: "The first of them", en: "Never expires, works until revoked" },
  expiryDay: { about: "The second: a field for the date is under it", en: "Until a date" },
  lastDay: { about: "aria-label of the field for that date", en: "Last day" },
  create: { about: "Button of the form", en: "Create the key" },

  shownOnce: {
    about: "In the panel that shows a new key, right after it is made",
    en: "This is the only time you can see the whole key. Once you leave this page, not even Kushi can get it back. If you lose it, revoke it and create another.",
  },
  copy: { about: "Button beside the new key: puts it on the clipboard", en: "Copy" },
  usage: {
    about:
      "Under the new key, for who sets up the service: {header} is code, Authorization: Bearer kushi_ik_…",
    en: "Send it in the header of each request: {header}",
  },
  saved: { about: "Button that closes that panel for good", en: "I’ve saved it" },
});
