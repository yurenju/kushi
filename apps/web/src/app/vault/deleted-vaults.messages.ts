import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Deleting a vault from the server, restoring it, and taking a folder off the vault list. */
export const deletedVaultsMessages = defineMessages("deleted-vaults", {
  deleteItem: {
    about: "Item of a vault’s ⋯ menu, the last: asks, then deletes the vault from the server",
    en: "Delete vault…",
  },
  removeItem: {
    about:
      "Item of a folder’s ⋯ menu on the vault list: takes the folder off the list; its files stay",
    en: "Remove from list",
  },
  removed: {
    about: "Notice, beside a button to undo it. {folder} is a folder on this computer",
    en: "“{folder}” was removed from the list. The files on this computer weren’t changed.",
  },
  undo: {
    about: "Button of a notice: takes back what was just done, deleting a vault say",
    en: "Undo",
  },
  deleteOffline: {
    about: "In a vault’s ⋯ menu and in the dialog: why deleting is off",
    en: "Can’t delete a vault while offline.",
  },
  title: {
    about: "Title of the dialog before a vault is deleted. {vault} is its name",
    en: "Delete the vault “{vault}”?",
  },
  published: {
    about:
      "Warning in the dialog. {count} is how many of the vault’s notes are published on a website",
    en: {
      one: "{count} article is published on a website. It stays there after this, and Kushi can’t update it anymore. To take it down, unpublish it first.",
      other:
        "{count} articles are published on a website. They stay there after this, and Kushi can’t update them anymore. To take them down, unpublish them first.",
    },
  },
  looking: {
    about: "In the dialog, until what is in the vault is known",
    en: "Checking what’s in this vault…",
  },
  countNotes: {
    about: "One item of {contents} in the sentence of the dialog",
    en: { one: "{count} note", other: "{count} notes" },
  },
  countOtherFiles: {
    about: "One item of {contents}: the files that are not notes, images mostly",
    en: { one: "{count} other file", other: "{count} other files" },
  },
  countTasks: {
    about: "One item of {contents} in the sentence of the dialog",
    en: { one: "{count} task", other: "{count} tasks" },
  },
  whatGoes: {
    about:
      "Text of the dialog. {contents} is a list: “2,140 notes, 386 other files, and 212 tasks”",
    en: "This vault has {contents}. They disappear from every device. You can restore the vault within 30 days; after that it’s deleted for good.",
  },
  emptyGoes: {
    about: "The same text, for a vault with no notes, files or tasks",
    en: "This vault is empty. It disappears from every device. You can restore it within 30 days; after that it’s deleted for good.",
  },
  folderStays: {
    about:
      "After that text, where this device syncs the vault to a folder on this computer. {folder} is the folder",
    en: "The folder “{folder}” on this computer and its files stay. They only stop syncing.",
  },
  typeName: {
    about:
      "Label of the box in the dialog where the vault’s name must be written before it can be deleted. {vault} is the name",
    en: "Type “{vault}” to confirm",
  },
  confirm: { about: "Button of the dialog: deletes the vault", en: "Delete vault" },
  cannotReach: {
    about: "In the dialog: what is in the vault could not be asked, so it cannot be deleted now",
    en: "Can’t reach the server, so the vault can’t be deleted now.",
  },
  notDeleted: {
    about: "In the dialog, once deleting failed",
    en: "Couldn’t delete the vault. Nothing was changed. Try again.",
  },
  deleted: {
    about: "Notice once it is done, beside a button to undo it. {vault} is the vault’s name",
    en: "“{vault}” was deleted. You can restore it within 30 days.",
  },
  recentlyDeleted: {
    about:
      "Line under the vaults on the server, a button that shows the deleted ones, which can still be restored. {count} is how many",
    en: { one: "Recently deleted vaults ({count})", other: "Recently deleted vaults ({count})" },
  },
  daysLeft: {
    about: "In the row of a deleted vault: when it can no longer be restored",
    en: { one: "Deleted for good in {count} day", other: "Deleted for good in {count} days" },
  },
  lastDay: {
    about: "In the row of a deleted vault with less than a day left",
    en: "Deleted for good within a day",
  },
  restore: { about: "Button in the row of a deleted vault: brings it back", en: "Restore" },
  restoreNamed: {
    about: "aria-label of that button. {vault} is the vault’s name",
    en: "Restore “{vault}”",
  },
  restoreOffline: {
    about: "Beside that button: why it is off",
    en: "Can’t restore a vault while offline.",
  },
  restored: {
    about: "Notice once a vault is back. {vault} is its name, maybe with a number added",
    en: "“{vault}” was restored.",
  },
  notRestored: {
    about: "Notice once restoring failed. {vault} is the vault’s name",
    en: "Couldn’t restore “{vault}”. Try again.",
  },
  goneTitle: {
    about:
      "Title of the whole screen: the vault that was open was deleted, on another device say. {vault} is its name",
    en: "“{vault}” was deleted",
  },
  goneTodayBy: {
    about:
      "Under that title, deleted today. {time} is the time of day, {device} is as “Chrome on Windows”",
    en: "It was deleted today at {time} on “{device}”. You can restore it within 30 days.",
  },
  goneToday: {
    about: "The same at {time}, where the device is not known",
    en: "It was deleted today at {time}. You can restore it within 30 days.",
  },
  goneBy: {
    about:
      "The same, deleted before today. {date} is a day, {time} the time of day, {device} the device",
    en: "It was deleted on {date} at {time} on “{device}”. You can restore it within 30 days.",
  },
  gone: {
    about: "The same, on {date} at {time}, where the device is not known",
    en: "It was deleted on {date} at {time}. You can restore it within 30 days.",
  },
  goneUnsent: {
    about:
      "Warning on that screen. {count} is how many notes were changed on this device and never reached the server",
    en: {
      one: "This device has changes to {count} note that haven’t reached the server. They’re sent by themselves once the vault is restored. If it isn’t, they disappear with it after 30 days.",
      other:
        "This device has changes to {count} notes that haven’t reached the server. They’re sent by themselves once the vault is restored. If it isn’t, they disappear with it after 30 days.",
    },
  },
  goneFolder: {
    about: "On that screen. {folder} is the folder on this computer the vault was synced to",
    en: "The folder “{folder}” on this computer and its files are all still there. They just don’t sync anymore.",
  },
  backToList: {
    about: "Main button of that screen: shows the list of vaults",
    en: "Back to the vault list",
  },
  restoreVault: {
    about: "The other button of that screen: brings the vault back and opens it",
    en: "Restore vault",
  },
  goneNotWritten: {
    about:
      "Notice: the vault open now was deleted, but what was written in it could not be kept, so it stays open. {vault} is its name",
    en: "“{vault}” was deleted, and some changes here couldn’t be saved. Copy them somewhere else before you leave.",
  },
});
