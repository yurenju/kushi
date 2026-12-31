import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Images pasted into a note or dropped on it. */
export const noteImagesMessages = defineMessages("note-images", {
  offline: {
    about: "Notice when images were pasted or dropped while the server can’t be reached",
    en: "You’re offline, so the image can’t be saved to the vault and wasn’t added. Add it again once you’re connected.",
  },
  tooLarge: {
    about:
      "Notice, one sentence of it. {count}: how many images. {limit}: the most a file can have, as “100 MB”",
    en: {
      one: "{count} image is over the {limit} limit and wasn’t added.",
      other: "{count} images are over the {limit} limit and weren’t added.",
    },
  },
  excluded: {
    about: "Notice when the vault’s settings leave out images in the note’s folder",
    en: "This vault excludes images in this location, so nothing was added.",
  },
  onlyImages: {
    about:
      "Notice when files that are no images were pasted or dropped on a note, alone or with images, which were added",
    en: "Only images can be put in a note. Drag other files to the sidebar to import them.",
  },
  notSaved: {
    about:
      "Notice over the names of images that were in the note already, but could not be saved after all. {note} is the note’s name",
    en: {
      one: "The image couldn’t be saved to the vault, so it was removed from “{note}”:",
      other: "{count} images couldn’t be saved to the vault, so they were removed from “{note}”:",
    },
  },
  notSavedKept: {
    about:
      "The same, when they are still in the note, which was changed or deleted meanwhile. {note} is the note’s name",
    en: {
      one: "An image in “{note}” couldn’t be saved to the vault:",
      other: "{count} images in “{note}” couldn’t be saved to the vault:",
    },
  },
  whyOffline: {
    about: "The reason, a sentence before “The image couldn’t be saved …”",
    en: "You’re offline.",
  },
  whyTooLarge: {
    about:
      "The reason, a sentence before “The image couldn’t be saved …”. {limit}: the most a file can have, as “100 MB”",
    en: "The limit is {limit}.",
  },
  whyExcluded: {
    about: "The reason, a sentence before “The image couldn’t be saved …”",
    en: "This vault excludes images in this location.",
  },
  asIs: {
    about:
      "Beside the pointer while images are dragged from the computer over a note: let go now, they are stored as they are",
    en: "Keep original",
  },
  asWebp: {
    about:
      "The same while Shift is held: let go now, they are converted to WebP and only that is stored",
    en: "Convert to WebP",
  },
  holdShift: {
    about: "Under “Keep original”, how to have the other. <key> is drawn as a key of the keyboard",
    en: "Hold <key>Shift</key> to convert to WebP",
  },
  letGoOfShift: {
    about:
      "Under “Convert to WebP”, how to have the other. <key> is drawn as a key of the keyboard",
    en: "Release <key>Shift</key> to keep the original",
  },
  notConverted: {
    about:
      "Notice over the names of images that were to be converted to WebP as they were put in a note, and could not be: the originals were stored instead",
    en: {
      one: "The image couldn’t be converted to WebP, so the original was saved:",
      other: "{count} images couldn’t be converted to WebP, so the originals were saved:",
    },
  },
});
