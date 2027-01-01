import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The sync status in the bar at the top, its details, and why a file did not sync. */
export const syncStatusMessages = defineMessages("sync-status", {
  label: {
    about: "aria-label of the details, which open from the bar at the top",
    en: "Sync status",
  },
  synced: { about: "In the bar at the top, very short", en: "Synced" },
  syncing: { about: "In the bar at the top, very short", en: "Syncing" },
  syncingSoFar: {
    about: "In the bar at the top, very short. {percent} is how much is done: 45%",
    en: "Syncing {percent}",
  },
  uploading: {
    about: "In the bar at the top, very short. {percent} is how much is done: 45%",
    en: "Uploading {percent}",
  },
  downloading: {
    about: "In the bar at the top, very short. {percent} is how much is done: 45%",
    en: "Downloading {percent}",
  },
  importing: {
    about: "In the bar at the top, very short. {percent} is how much is done: 45%",
    en: "Importing {percent}",
  },
  offline: {
    about: "In the bar at the top, very short: the server cannot be reached",
    en: "Offline",
  },
  offlinePending: {
    about: "In the bar at the top, very short: {count} changes wait to be sent",
    en: { one: "Offline · {count} to send", other: "Offline · {count} to send" },
  },
  signedOut: {
    about:
      "In the bar at the top, very short, and heading of the details: the server no longer accepts this device’s sign-in",
    en: "Sign-in expired",
  },
  signInToSync: {
    about: "Under that heading, and in the notice that says so, after signInEnded",
    en: "Sign in again to go on syncing. Until then, changes stay on this device.",
  },
  signInEnded: {
    about: "First sentence of the notice: the server no longer accepts this device’s sign-in",
    en: "Your sign-in has expired.",
  },
  signInAgain: {
    about: "Button in the notice and the details: leads to the server’s sign-in page",
    en: "Sign in again",
  },
  outdatedServer: {
    about:
      "In the bar at the top, very short, and heading of the details: the server’s version is older than this Kushi needs",
    en: "Server out of date",
  },
  outdatedApp: {
    about:
      "In the bar at the top, very short, and heading of the details: this Kushi is older than the server needs",
    en: "Kushi out of date",
  },
  waitHere: {
    about: "In the details while the server takes nothing from this device",
    en: {
      one: "{count} change has not been sent and stays on this device.",
      other: "{count} changes have not been sent and stay on this device.",
    },
  },
  needsPermission: {
    about:
      "In the bar at the top, and heading of the details: the browser has to be asked for the folder on this computer again",
    en: "Sync paused: permission needed",
  },
  unsynced: {
    about: "In the bar at the top, very short: {count} files are too large for the server",
    en: { one: "Synced · {count} file not synced", other: "Synced · {count} files not synced" },
  },
  failed: {
    about: "In the bar at the top, and heading of the details: the server failed on {count} files",
    en: { one: "{count} file failed to sync", other: "{count} files failed to sync" },
  },
  justNow: { about: "How long ago, beside Last synced", en: "Just now" },
  minutesAgo: {
    about: "How long ago, beside Last synced",
    en: { one: "{count} minute ago", other: "{count} minutes ago" },
  },
  hoursAgo: {
    about: "How long ago, beside Last synced",
    en: { one: "{count} hour ago", other: "{count} hours ago" },
  },
  daysAgo: {
    about: "How long ago, beside Last synced",
    en: { one: "{count} day ago", other: "{count} days ago" },
  },
  tooLarge: {
    about:
      "Beside a file that did not sync: why. {size} is its size, {limit} the most the server takes: 100 MB",
    en: "{size}, over the {limit} limit",
  },
  serverFailed: {
    about: "Beside a file that did not sync: why",
    en: "Server error, will try again later",
  },
  serverFailedSeconds: {
    about: "Beside a file that did not sync: why, and when it is tried again",
    en: {
      one: "Server error, will try again in {count} second",
      other: "Server error, will try again in {count} seconds",
    },
  },
  serverFailedMinutes: {
    about: "Beside a file that did not sync: why, and when it is tried again",
    en: {
      one: "Server error, will try again in {count} minute",
      other: "Server error, will try again in {count} minutes",
    },
  },
  changedElsewhere: {
    about: "Beside a file that did not sync: why. It was deleted on this computer",
    en: "Changed on another device, so not deleted",
  },
  vaultSynced: {
    about: "Heading of the details. {vault} is the vault’s name",
    en: "“{vault}” is synced",
  },
  vaultSyncing: {
    about: "Heading of the details. {vault} is the vault’s name",
    en: "Syncing “{vault}”",
  },
  folderUploading: {
    about:
      "Heading of the details. {folder} is a folder on this computer, {vault} the vault on the server",
    en: "Uploading the folder “{folder}” on this computer to “{vault}”",
  },
  vaultDownloading: {
    about:
      "Heading of the details. {vault} is the vault on the server, {folder} a folder on this computer",
    en: "Downloading “{vault}” to the folder “{folder}” on this computer",
  },
  isOffline: { about: "Heading of the details", en: "Offline" },
  vaultUnsynced: {
    about:
      "Heading of the details. {vault} is the vault’s name, {count} files are too large for the server",
    en: {
      one: "“{vault}” is synced, except for {count} file",
      other: "“{vault}” is synced, except for {count} files",
    },
  },
  lastSynced: {
    about: "Name of a line in the details; at its end, how long ago",
    en: "Last synced",
  },
  localFolder: {
    about: "Name of a line in the details; at its end, the folder’s name",
    en: "Folder on this computer",
  },
  folderName: { about: "At the end of that line. {folder} is the folder’s name", en: "“{folder}”" },
  server: { about: "Name of a line in the details; at its end, notes.example.com", en: "Server" },
  filesDone: {
    about: "Under a progress bar: {done} of {count} files",
    en: { one: "{done} of {count} file", other: "{done} of {count} files" },
  },
  filesSent: {
    about: "Under a progress bar: {done} of {count} files are sent or received",
    en: { one: "{done} of {count} file transferred", other: "{done} of {count} files transferred" },
  },
  more: {
    about: "Under the files that did not sync, of which only some are listed",
    en: { one: "{count} more", other: "{count} more" },
  },
  retryNow: {
    about: "Button in the details: syncs without waiting for the next try",
    en: "Try now",
  },
  allowFolder: {
    about:
      "Button in the details: asks the browser for the folder on this computer again. {folder} is its name",
    en: "Keep using “{folder}”",
  },
  onlyWhileOpen: {
    about: "Small print in the details, for a vault that syncs to a folder on this computer",
    en: "Kushi doesn’t sync while closed. It catches up the next time you open it.",
  },
  activity: {
    about:
      "Link in the details: opens the page that lists what was changed in the vault, and by whom",
    en: "Activity log",
  },
  uploadPauses: {
    about: "Small print in the details",
    en: "Pauses when you close Kushi, and goes on the next time you open it.",
  },
  downloadPauses: {
    about: "Small print in the details",
    en: "Until it is done, notes not downloaded yet still open from the server. Pauses when you close Kushi, and goes on the next time you open it.",
  },
  importPauses: {
    about: "Small print in the details",
    en: "Imported notes show in the file tree right away. Pauses when you close Kushi. To go on, open it again and drop the same folder once more.",
  },
  willSync: { about: "In the details while offline", en: "Syncs by itself once back online." },
  willSend: {
    about: "In the details while offline",
    en: {
      one: "{count} change hasn’t been sent. It will be once back online.",
      other: "{count} changes haven’t been sent. They will be once back online.",
    },
  },
  allowToGoOn: {
    about: "In the details. {folder} is a folder on this computer",
    en: "To go on syncing “{folder}”, the browser needs your permission. Until then, changes are kept in Kushi.",
  },
  stayHere: {
    about:
      "In the details, about the files too large for the server. {folder} is a folder on this computer",
    en: "Files over the limit stay in the folder “{folder}” on this computer. They aren’t sent to the server, and other devices don’t see them.",
  },
  othersGoOn: {
    about: "In the details, after some files failed",
    en: "Other files sync as usual.",
  },
  fileTooLarge: {
    about:
      "In place of a file that is opened but did not sync. {size} is its size, {limit} the most the server takes: 100 MB",
    en: "{size}, over the {limit} limit, so it isn’t synced to the server.",
  },
  onlyOnThisComputer: {
    about: "On the next line. {folder} is a folder on this computer",
    en: "It is only in the folder “{folder}” on this computer. Other devices don’t see it.",
  },
});
