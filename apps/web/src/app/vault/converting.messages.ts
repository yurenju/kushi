import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Converting an image already in the vault to WebP: the menu, the dialog that asks, and how it went. */
export const convertingMessages = defineMessages("converting", {
  item: {
    about: "Menu item of an image: asks before it converts the file",
    en: "Convert to WebP…",
  },
  menu: { about: "aria-label of the menu of an image in a note", en: "Image" },
  title: {
    about: "Title of the dialog. {name} is the image’s file name",
    en: "Convert “{name}” to WebP?",
  },
  now: { about: "In that dialog, before the image’s size as it is", en: "Now" },
  after: { about: "In that dialog, before its size once converted", en: "After" },
  pixels: {
    about: "How large an image is, in pixels: {width} across and {height} down",
    en: "{width} × {height}",
  },
  working: { about: "In that dialog, after “After”, until it is known", en: "Converting…" },
  notes: {
    about: "One of {uses} in the dialog: how many notes show or link to the image",
    en: { one: "{count} note", other: "{count} notes" },
  },
  canvases: {
    about: "One of {uses} in the dialog: how many canvases show or link to the image",
    en: { one: "{count} canvas", other: "{count} canvases" },
  },
  tasks: {
    about: "One of {uses} in the dialog: how many tasks show or link to the image",
    en: { one: "{count} task", other: "{count} tasks" },
  },
  used: {
    about:
      "In the dialog. {uses} is a list of what shows or links to the image, as “2 notes, 1 canvas”; {file} is the new file’s name",
    en: "What uses it ({uses}) will link to “{file}”. The original goes to the trash.",
  },
  notUsed: {
    about: "The same when nothing uses the image. {file} is the new file’s name",
    en: "Nothing uses it. The new file is “{file}”, and the original goes to the trash.",
  },
  unread: {
    about: "In the dialog: files that may link to the image, or not",
    en: {
      one: "{count} file couldn’t be read. If it may use the image, the original stays where it is.",
      other:
        "{count} files couldn’t be read. If one of them may use the image, the original stays where it is.",
    },
  },
  notSmaller: {
    about: "In the dialog, why the button is off",
    en: "It wouldn’t get smaller as a WebP, so there is no need to convert it.",
  },
  tooLong: {
    about:
      "In the dialog, why the button is off: the settings say not to shrink images. {most} is the most a WebP can have",
    en: "A WebP can’t be over {most} pixels on a side. Set a maximum size in the settings.",
  },
  cannot: {
    about: "In the dialog, why the button is off",
    en: "This image couldn’t be converted.",
  },
  cannotRead: { about: "In the dialog, why the button is off", en: "This image couldn’t be read." },
  convert: { about: "Button of the dialog", en: "Convert to WebP" },
  converted: {
    about: "Notice once it is done. {name} is the new file’s name",
    en: "Converted to “{name}”. The original is in the trash.",
  },
  linksLeft: {
    about:
      "Notice when some links could not be changed, a sentence before which ones. {name} is the new file’s name",
    en: "Converted to “{name}”. The original stays where it is, as it may still be used.",
  },
  notOnServer: {
    about:
      "Notice: the new file or the changed links did not get to the server, so other devices still need the original. {name} is the new file’s name",
    en: "Converted to “{name}”. Not everything has reached the server yet, so the original stays where it is.",
  },
  originalChanged: {
    about: "Notice: it was changed while it was converted. {name} is the new file’s name",
    en: "Converted to “{name}”. The original was changed meanwhile, so it stays where it is.",
  },
  originalGone: {
    about:
      "Notice: it was moved or deleted elsewhere while it was converted. {name} is the new file’s name",
    en: "Converted to “{name}”. The original is no longer where it was.",
  },
  originalStays: {
    about: "Notice when moving it to the trash failed. {name} is the new file’s name",
    en: "Converted to “{name}”. The original couldn’t be moved to the trash and stays where it is.",
  },
  notConverted: {
    about: "Notice, a sentence before the reason. {name} is the image’s file name",
    en: "“{name}” wasn’t converted.",
  },
  whyChanged: { about: "The reason", en: "It was changed while the dialog was open." },
  whyGone: { about: "The reason", en: "It is no longer where it was." },
  whyExcluded: {
    about: "The reason",
    en: "This vault excludes WebP images in this location.",
  },
  whyNotStored: { about: "The reason", en: "The new file couldn’t be saved." },
  whyOffline: { about: "The reason", en: "It can’t be converted while offline." },
  whyFirstSync: { about: "The reason", en: "It can’t be converted until the sync is done." },
  whyUnsynced: { about: "The reason", en: "This file isn’t synced." },
  offline: {
    about: "Small print at the end of the menu of an image in a note, why the item is off",
    en: "Can’t convert while offline",
  },
  firstSync: {
    about:
      "Small print at the end of the menu of an image in a note, why the item is off: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t convert until the sync is done",
  },
  unsynced: {
    about: "Small print at the end of the menu of an image in a note, why the item is off",
    en: "Can’t convert: this file isn’t synced",
  },
});
