import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Deleting an image from a note: the menu, the dialog that asks, and how it went. */
export const removingImageMessages = defineMessages("removing-image", {
  menu: { about: "aria-label of the menu of an image in a note", en: "Image" },
  item: {
    about: "Menu item of an image in a note: asks before it takes the image out",
    en: "Delete image…",
  },
  button: {
    about: "Button under an image shown enlarged on a phone: asks before it takes the image out",
    en: "Delete image",
  },
  stillStoring: {
    about: "Small print at the end of the menu, why the item is off: the image was just added",
    en: "Still saving the image",
  },
  title: {
    about:
      "Title of the dialog when nothing else uses the image, so the file goes to the trash. {name} is its file name",
    en: "Delete “{name}”?",
  },
  toTrash: {
    about: "Under that title: what becomes of it",
    en: "It is removed from this note, and the file goes to the trash, where it can be restored for 30 days.",
  },
  toVaultTrash: {
    about: "The same for a vault in a folder on the computer",
    en: "It is removed from this note, and the file goes to the .trash folder in the vault.",
  },
  delete: { about: "Red button of that dialog", en: "Delete" },
  titleFileStays: {
    about:
      "Title of the dialog when the file stays, as something else uses it or may. {name} is the image’s file name",
    en: "Remove “{name}” from this note?",
  },
  fileStays: {
    about: "Under that title, before what else uses it, or why that isn’t known",
    en: "The file stays.",
  },
  usedHere: {
    about: "In that dialog: the same note has the image, or a link to it, in another place too",
    en: "This note uses it in another place too.",
  },
  usedByNotes: {
    about: "In that dialog, over a list of the {count} other notes with the image or a link to it",
    en: { one: "{count} other note uses it:", other: "{count} other notes use it:" },
  },
  usedOnCanvases: {
    about: "The same, over a list of the {count} canvases",
    en: { one: "{count} canvas uses it:", other: "{count} canvases use it:" },
  },
  usedByTasks: {
    about: "The same, over a list of the {count} tasks whose description uses it",
    en: {
      one: "The description of {count} task uses it:",
      other: "The descriptions of {count} tasks use it:",
    },
  },
  offline: {
    about: "In that dialog and in the notice: why the file stays",
    en: "While offline, it isn’t known whether something else uses it.",
  },
  remove: { about: "Red button of that dialog", en: "Remove" },
  deleted: {
    about: "Notice: it is out of the note, and the file in the trash. {name} is its file name",
    en: "Deleted “{name}”.",
  },
  removed: {
    about:
      "Notice: it is out of the note, and the file, if there is one, stays. May be followed by why. {name} is its file name",
    en: "Removed “{name}” from this note.",
  },
  whyUsed: {
    about: "After that: why the file was not deleted after all",
    en: "Something else may use it, so the file stays.",
  },
  whyOffline: {
    about: "After that: why the file was not deleted after all",
    en: "While offline, it isn’t known whether something else uses it, so the file stays.",
  },
  whyNotSaved: {
    about: "After that: why the file was not deleted",
    en: "The note isn’t saved yet, so the file stays.",
  },
  whyNotOnServer: {
    about: "After that: why the file was not deleted",
    en: "The note hasn’t reached the server yet, so the file stays.",
  },
  whyNotTrashed: {
    about: "After that: why the file was not deleted",
    en: "The file couldn’t be moved to the trash and stays where it is.",
  },
  undo: { about: "Button of those notices: brings the image back", en: "Undo" },
  restoring: {
    about: "Notice while the file comes back from the trash. {name} is its file name",
    en: "Restoring “{name}”…",
  },
  restored: {
    about: "Notice: the image is in the note again. {name} is its file name",
    en: "Restored “{name}”.",
  },
  notRestored: {
    about:
      "Notice when neither the file nor the image in the note came back, a sentence before the reason. {name} is its file name",
    en: "“{name}” wasn’t restored.",
  },
  whyNotRestoredOffline: { about: "The reason", en: "It can’t be restored while offline." },
  whyNotRestoredFirstSync: {
    about: "The reason",
    en: "It can’t be restored until the sync is done.",
  },
  whyNotInTrash: { about: "The reason", en: "It is no longer in the trash." },
  whyTaken: { about: "The reason", en: "Something else is where it was." },
  whyNotPutBack: { about: "The reason", en: "The file couldn’t be taken out of the trash." },
  notPutBack: {
    about:
      "Notice: the note can’t be written, or is gone, so the image isn’t in it again. {name} is its file name",
    en: "“{name}” couldn’t be put back in the note.",
  },
  fileIsThere: { about: "After that, when the image has a file", en: "The file is where it was." },
  notFound: {
    about: "Notice: the image was taken out of the note meanwhile. {name} is its file name",
    en: "“{name}” is no longer in this note.",
  },
  enlarged: {
    about: "aria-label of an image shown over the whole screen of a phone. {name} is its file name",
    en: "“{name}”, enlarged",
  },
});
