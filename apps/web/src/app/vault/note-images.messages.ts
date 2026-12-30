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
});
