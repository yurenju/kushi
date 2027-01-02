import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The texts of the activity log: its page, its entries, and the latest of them in the sync status. */
export const activityMessages = defineMessages("activity", {
  history: {
    about:
      "Button at the end of an entry that says a note was changed: opens the page that shows what was changed in it",
    en: "Change history",
  },
  historyOf: {
    about: "What a screen reader says for that button. {name}: the note",
    en: "Change history of “{name}”",
  },
  title: {
    about: "Heading of the page of the activity log, the record of what happened in the vault",
    en: "Activity log",
  },
  intro: {
    about: "Under the heading. {vault}: the vault's name",
    en: "What happened in “{vault}” in the last 90 days, the same on every device.",
  },
  lastSynced: {
    about:
      "Under the heading: when this device last synced. {ago}: how long ago, as “2 minutes ago”",
    en: "Last synced: {ago}",
  },
  filter: { about: "aria-label of the two buttons “All” and “Problems only”", en: "Show" },
  all: { about: "Button: shows every entry", en: "All" },
  problemsOnly: {
    about:
      "Button: shows only the entries that are problems, while it is not known how many there are",
    en: "Problems only",
  },
  problemsCounted: {
    about: "Button: shows only the entries that are problems. count: how many there are",
    en: { one: "Problems only · {count}", other: "Problems only · {count}" },
  },
  noProblems: {
    about: "In place of the entries, with “Problems only” on and no problem",
    en: "No problems.",
  },
  empty: { about: "In place of the entries, when there are none", en: "Nothing here yet." },
  loading: {
    about: "In place of the entries while they are being read",
    en: "Loading the activity log…",
  },
  offline: {
    about: "In place of the entries, over a button to try again",
    en: "The activity log isn’t available offline.",
  },
  failed: {
    about: "In place of the entries, over a button to try again",
    en: "Can’t load the activity log.",
  },
  olderFailed: {
    about: "At the end of the entries, over the button for older ones",
    en: "Can’t load older entries.",
  },
  showOlder: { about: "Button at the end of the entries", en: "Show older entries" },
  noOlder: {
    about: "At the end of the last entries",
    en: "Entries older than 90 days have been removed.",
  },
  problem: { about: "aria-label of the mark before an entry that is a problem", en: "Problem" },

  today: {
    about: "Heading over today's entries. {date}: the date, as “December 10”",
    en: "Today · {date}",
  },
  yesterday: {
    about: "Heading over yesterday's entries. {date}: the date, as “December 9”",
    en: "Yesterday · {date}",
  },
  tasks: {
    about:
      "In an entry, in place of the path of the file that holds the tasks: the name of the task page, a link to it",
    en: "Tasks",
  },

  device: {
    about: "Under an entry: the device that did it. {browser}: as “Chrome”; {system}: as “macOS”",
    en: "{browser} on {system}",
  },
  deviceInApp: {
    about:
      "Under an entry: the device that did it. {app}: the app's name, as “Kushi”; {browser}: as “Chrome”; {system}: as “macOS”",
    en: "{app} · {browser} on {system}",
  },
  deviceGone: {
    about: "Under an entry, in place of a device that is not authorized any more",
    en: "A device no longer authorized",
  },
  key: {
    about: "Under an entry: the integration key it was done with. {name}: the key's name",
    en: "Integration key “{name}”",
  },
  keyGone: {
    about: "Under an entry, in place of an integration key that was revoked",
    en: "A revoked integration key",
  },

  created: { about: "Entry of the log. {path}: the file, a link", en: "Created {path}" },
  createdFolder: { about: "Entry of the log. {path}: the folder", en: "Created folder {path}" },
  changed: { about: "Entry of the log. {path}: the file, a link", en: "Changed {path}" },
  changedByRename: {
    about: "Under the entry of a changed file: why it was changed",
    en: "The links in it were updated after a rename",
  },
  deleted: { about: "Entry of the log. {path}: the file", en: "Deleted {path}" },
  deletedFolder: { about: "Entry of the log. {path}: the folder", en: "Deleted folder {path}" },
  inTrash: {
    about:
      "Under the entry of a deleted file. {trash}: “the trash”, which opens the page with the deleted files",
    en: "In {trash}. It can be restored within 30 days.",
  },
  trash: {
    about: "The link in “In {trash}. It can be restored within 30 days.”",
    en: "the trash",
  },
  renamedFile: {
    about:
      "Entry of the log, for a file renamed. {from}: the path of the file before; {to}: its path now, a link",
    en: "Renamed {from} to {to}",
  },
  renamedFileLinks: {
    about:
      "Entry of the log, for a file renamed. {from}: the path of the file before; {to}: its path now, a link; count: how many notes had links to it, which were updated",
    en: {
      one: "Renamed {from} to {to} and updated the links in {count} note",
      other: "Renamed {from} to {to} and updated the links in {count} notes",
    },
  },
  movedFile: {
    about:
      "Entry of the log, for a file moved to another folder. {from}: the path of the file before; {to}: its path now, a link",
    en: "Moved {from} to {to}",
  },
  movedFileLinks: {
    about:
      "Entry of the log, for a file moved to another folder. {from}: the path of the file before; {to}: its path now, a link; count: how many notes had links to it, which were updated",
    en: {
      one: "Moved {from} to {to} and updated the links in {count} note",
      other: "Moved {from} to {to} and updated the links in {count} notes",
    },
  },
  renamedFolder: {
    about:
      "Entry of the log, for a folder renamed. {from}: the path of the folder before; {to}: its path now",
    en: "Renamed folder {from} to {to}",
  },
  renamedFolderLinks: {
    about:
      "Entry of the log, for a folder renamed. {from}: the path of the folder before; {to}: its path now; count: how many notes had links to it, which were updated",
    en: {
      one: "Renamed folder {from} to {to} and updated the links in {count} note",
      other: "Renamed folder {from} to {to} and updated the links in {count} notes",
    },
  },
  movedFolder: {
    about:
      "Entry of the log, for a folder moved to another folder. {from}: the path of the folder before; {to}: its path now",
    en: "Moved folder {from} to {to}",
  },
  movedFolderLinks: {
    about:
      "Entry of the log, for a folder moved to another folder. {from}: the path of the folder before; {to}: its path now; count: how many notes had links to it, which were updated",
    en: {
      one: "Moved folder {from} to {to} and updated the links in {count} note",
      other: "Moved folder {from} to {to} and updated the links in {count} notes",
    },
  },
  relinked: {
    about: "aria-label of the list of notes under the entry of a rename or a move",
    en: "Notes with updated links",
  },
  conflictCopy: {
    about:
      "Entry of the log. {path}: the file, a link; {copy}: the conflict copy made of it, a link",
    en: "{path} was changed on both sides. This device’s version was saved as {copy}",
  },

  imported: {
    about:
      "Entry of the log. {folder}: where the files went, a folder or the vault's name; count: how many files",
    en: {
      one: "Imported into “{folder}”: {count} file",
      other: "Imported into “{folder}”: {count} files",
    },
  },
  importedPart: {
    about:
      "Entry of the log, for an import with files that did not come in. {folder}: where the files went, a folder or the vault's name; count: how many came in; {left}: how many did not",
    en: {
      one: "Imported into “{folder}”: {count} file, {left} left out",
      other: "Imported into “{folder}”: {count} files, {left} left out",
    },
  },
  notImported: { about: "aria-label of the list of files under that entry", en: "Files left out" },
  notImportedWhy: {
    about: "One of that list. {path}: the file; {why}: why, as “Can’t read this file”",
    en: "{path}: {why}",
  },
  moreNotImported: {
    about: "At the end of that list, when it does not have all of them. count: how many more",
    en: { one: "{count} more", other: "{count} more" },
  },
  tooLarge: {
    about:
      "Why a file was not imported. {size}: its size, as “300 MB”; {limit}: the largest there can be",
    en: "{size}, over the {limit} limit",
  },
  notReadable: { about: "Why a file was not imported", en: "Can’t read this file" },
  alreadyThere: { about: "Why a file was not imported", en: "There’s already a file there" },
  notWritten: { about: "Why a file was not imported", en: "Can’t write to the vault" },

  syncFailed: {
    about: "Entry of the log, for a file. {path}: the file, a link",
    en: "{path} failed to sync",
  },
  serverError: {
    about: "Under that entry. {status}: the number of the server's error, as “503”",
    en: "The server had an error ({status}). Kushi will try again automatically.",
  },
  notDeleted: {
    about: "Entry of the log, for a file deleted offline. {path}: the file, a link",
    en: "{path} wasn’t deleted",
  },
  notDeletedWhy: {
    about: "Under that entry",
    en: "It was deleted while offline, but another device changed it after that, so it was kept.",
  },
  notSynced: {
    about: "Entry of the log, for a file too large. {path}: the file, a link",
    en: "{path} didn’t sync",
  },
  tooLargeToSync: {
    about:
      "Under that entry. {size}: the file's size, as “300 MB”; {limit}: the largest there can be",
    en: "{size}, over the {limit} limit.",
  },
  tooLargeKept: {
    about:
      "Under that entry. {size}: the file's size, as “300 MB”; {limit}: the largest there can be; {folder}: the name of the folder it stays in",
    en: "{size}, over the {limit} limit. It stays in the folder “{folder}” on the computer.",
  },
  synced: {
    about: "Entry of the log, for a file that had not synced before. {path}: the file, a link",
    en: "{path} is synced now",
  },
  noLongerSynced: {
    about: "Entry of the log, for a file that had not synced before. {path}: the file, a link",
    en: "{path} won’t be synced anymore",
  },
  excluded: { about: "Under that entry", en: "The exclusion rules (.kushi/ignore) leave it out." },
  deletedUnsynced: {
    about: "Entry of the log, for a file that had not synced before. {path}: the file",
    en: "{path} was deleted and doesn’t need to sync anymore",
  },
  reasonChanged: {
    about: "Entry of the log, for a file that had not synced before. {path}: the file, a link",
    en: "{path} still doesn’t sync, for a different reason",
  },
  newReason: { about: "Under that entry", en: "The new reason is in the more recent entry." },

  latest: {
    about:
      "In the sync status: the latest entry of the activity log, from today. {time}: as “09:12”; {what}: what happened, as “Changed 1 note”",
    en: "Latest: {time} · {what}",
  },
  latestYesterday: {
    about:
      "In the sync status: the latest entry of the activity log, from yesterday. {time}: as “09:12”; {what}: what happened, as “Changed 1 note”",
    en: "Latest: yesterday, {time} · {what}",
  },
  latestOn: {
    about:
      "In the sync status: the latest entry of the activity log. {date}: the day, as “December 2”; {time}: as “09:12”; {what}: what happened, as “Changed 1 note”",
    en: "Latest: {date}, {time} · {what}",
  },
  sumCreatedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "Created 1 note",
  },
  sumCreatedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "Created 1 file",
  },
  sumCreatedFolder: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one folder",
    en: "Created 1 folder",
  },
  sumChangedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "Changed 1 note",
  },
  sumChangedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "Changed 1 file",
  },
  sumDeletedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "Deleted 1 note",
  },
  sumDeletedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "Deleted 1 file",
  },
  sumDeletedFolder: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one folder",
    en: "Deleted 1 folder",
  },
  sumMovedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "Moved 1 note",
  },
  sumMovedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "Moved 1 file",
  },
  sumMovedFolder: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one folder",
    en: "Moved 1 folder",
  },
  sumNotSyncedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note didn’t sync",
  },
  sumNotSyncedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file didn’t sync",
  },
  sumSyncFailedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note failed to sync",
  },
  sumSyncFailedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file failed to sync",
  },
  sumNotDeletedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note wasn’t deleted",
  },
  sumNotDeletedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file wasn’t deleted",
  },
  sumSyncedNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note is synced now",
  },
  sumSyncedFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file is synced now",
  },
  sumNoLongerNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note won’t be synced anymore",
  },
  sumNoLongerFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file won’t be synced anymore",
  },
  sumReasonNote: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one note",
    en: "1 note still doesn’t sync, for a different reason",
  },
  sumReasonFile: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: what happened to one file",
    en: "1 file still doesn’t sync, for a different reason",
  },
  sumConflict: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: a conflict copy was made",
    en: "Saved 1 conflict copy",
  },
  sumImported: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: an import. count: how many files",
    en: { one: "Imported {count} file", other: "Imported {count} files" },
  },
  sumImportedPart: {
    about:
      "In the sync status, after the time of the latest entry of the activity log: an import with files that did not come in. count: how many came in; {left}: how many did not",
    en: {
      one: "Imported {count} file, {left} left out",
      other: "Imported {count} files, {left} left out",
    },
  },
});
