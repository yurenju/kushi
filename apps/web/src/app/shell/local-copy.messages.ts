import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Starting and stopping to sync a vault on a server to a folder on this computer (本機副本). */
export const localCopyMessages = defineMessages("local-copy", {
  stopTitle: {
    about: "Title of the dialog that confirms. {folder} is the folder on this computer",
    en: "Stop syncing to the folder “{folder}” on this computer?",
  },
  stopUnsent: {
    about: "Warning in that dialog while offline",
    en: {
      one: "Offline, and changes in {count} note haven’t reached the server. If you stop now, they stay only in the folder on this computer.",
      other:
        "Offline, and changes in {count} notes haven’t reached the server. If you stop now, they stay only in the folder on this computer.",
    },
  },
  stopText: {
    about:
      "Text of that dialog. {vault} is the vault’s name, {access} what this device keeps from then on, as the setting Offline access calls it",
    en: "The files in the folder stay on this computer, but no longer sync with the server. “{vault}” on the server is not affected. This device changes to “{access}”.",
  },
  stop: { about: "Button of that dialog", en: "Stop syncing" },
  stopAnyway: {
    about: "The same button when changes have not reached the server",
    en: "Stop syncing anyway",
  },
  stopFailed: {
    about: "Notice: the browser refused. {folder} is the folder on this computer",
    en: "Can’t delete .kushi/local/ in the folder “{folder}” on this computer. It is still syncing.",
  },
  cannotUse: {
    about: "Notice: the browser refused the folder picked",
    en: "Can’t use this folder on this computer.",
  },
  uploadTitle: {
    about:
      "Title of the dialog, after a folder with files was picked for an empty vault. {folder} is the folder, {vault} the vault’s name",
    en: "Sync the folder “{folder}” with “{vault}”?",
  },
  uploadText: {
    about:
      "Text of that dialog. {vault} is the vault’s name; the folder has {notes} notes and {others} other files",
    en: "“{vault}” is empty now. The files in the folder (notes: {notes}, other files: {others}) will be uploaded to it, and from then on the two stay in sync.",
  },
  rulesThere: {
    about:
      "Text of that dialog; the folder has the file with rules, and none of its files match them",
    en: "Files that match the rules in the folder’s .kushi/ignore are not uploaded.",
  },
  rulesMade: {
    about:
      "Text of that dialog; Kushi writes the file with rules into the folder, and none of its files match them",
    en: "Rules for what not to upload will be written to the folder’s .kushi/ignore.",
  },
  leftOutRulesThere: {
    about:
      "Text of that dialog; the folder has the file with rules. {names} are the files left out: .DS_Store, .git/",
    en: "Not uploaded: {names}. The rules are in the folder’s .kushi/ignore.",
  },
  leftOutRulesMade: {
    about:
      "Text of that dialog; Kushi writes the file with rules into the folder. {names} are the files left out: .DS_Store, .git/",
    en: "Not uploaded: {names}. The rules will be written to the folder’s .kushi/ignore.",
  },
  manyLeftOutRulesThere: {
    about:
      "Text of that dialog; the folder has the file with rules. {names} are the first of {count} files left out: .DS_Store, .git/",
    en: "Not uploaded: {count} items, among them {names}. The rules are in the folder’s .kushi/ignore.",
  },
  manyLeftOutRulesMade: {
    about:
      "Text of that dialog; Kushi writes the file with rules into the folder. {names} are the first of {count} files left out: .DS_Store, .git/",
    en: "Not uploaded: {count} items, among them {names}. The rules will be written to the folder’s .kushi/ignore.",
  },
  upload: { about: "Button of that dialog", en: "Upload and sync" },
  refusedTitle: {
    about:
      "Title of the dialog, after a folder with files was picked for a vault with files. {folder} is the folder, {vault} the vault’s name",
    en: "Can’t sync “{folder}” with “{vault}”",
  },
  refusedText: {
    about: "Warning in that dialog. {folder} is the folder, {vault} the vault’s name",
    en: "Both “{folder}” and “{vault}” already have files. Choose an empty folder. To put the files of “{folder}” into “{vault}”, drag it onto the sidebar to import it.",
  },
  pickOther: {
    about: "Button of that dialog: opens the system’s folder picker again",
    en: "Choose another folder…",
  },
});
