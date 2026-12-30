import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/**
 * Publishing (發布) a note: the publish screen (發布畫面), what came of it, and
 * a note that is published. The settings have their own
 * (publishing-settings.messages.ts), and use the reasons here too.
 */
export const publishingMessages = defineMessages("publishing", {
  offline: {
    about: "Small print at the end of a note’s menu, why “Publish…” is off",
    en: "Can’t publish while offline",
  },
  firstSync: {
    about:
      "Small print at the end of a note’s menu, why “Publish…” is off: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t publish until the sync is done",
  },
  unsynced: {
    about: "Small print at the end of a note’s menu, why “Publish…” is off",
    en: "Can’t publish: this note isn’t synced",
  },
  underWay: {
    about: "Small print at the end of a note’s menu, why “Publish…” is off",
    en: "This note is being published",
  },

  title: {
    about: "Title of the publish screen. {site} is the website’s host, as example.com",
    en: "Publish to {site}",
  },
  name: {
    about:
      "Label of a box: a short name for the article in English letters, which goes into its address",
    en: "English name",
  },
  nameAbout: {
    about: "Under that box",
    en: "Part of the address. It can’t be changed after publishing.",
  },
  nameWrong: {
    about: "Problem under that box",
    en: "Use only lowercase English letters, numbers and “-”.",
  },
  nameMissing: {
    about: "Stands for the English name in the address, while none is typed; put between < and >",
    en: "English name",
  },
  address: { about: "Label of the article’s address on the website", en: "Address" },
  place: {
    about: "Label of where the article’s file goes. {repo} is the GitHub repo, as owner/name",
    en: "Location in {repo}",
  },
  mayBeEmpty: {
    about: "After the name of a property that may be left empty. {property} is that name",
    en: "{property} (optional)",
  },
  empty: {
    about: "Problem under the box of a property that has to be filled in",
    en: "This can’t be empty.",
  },
  changed: {
    about:
      "Warning on the publish screen: another device or program changed the note since the screen opened",
    en: "The note was just changed elsewhere. What you see here is how it is now.",
  },
  missingImages: {
    about:
      "Problem on the publish screen: the note shows images that are not in the vault. {names} are their file names",
    en: {
      one: "Can’t find the image {names}, so the note can’t be published yet. Put it back, or take it out of the note.",
      other:
        "Can’t find {count} images, so the note can’t be published yet: {names}. Put them back, or take them out of the note.",
    },
  },
  largeImages: {
    about:
      "Problem on the publish screen: images over the size one may have. {names} are their file names, {limit} is that size, as 20 MB",
    en: {
      one: "The image {names} is over {limit}, which is too large to publish. Make it smaller.",
      other:
        "{count} images are over {limit}, which is too large to publish: {names}. Make them smaller.",
    },
  },
  imagesTogether: {
    about:
      "Problem on the publish screen. {size} is how large all images of the note are together, {limit} is the most they may be, as 100 MB",
    en: "The images are {size} together. An article can have at most {limit}.",
  },
  tooManyImages: {
    about:
      "Problem on the publish screen: {count} is how many images the note has, {limit} is the most it may have, 50",
    en: {
      one: "The note has {count} image. An article can have at most {limit}.",
      other: "The note has {count} images. An article can have at most {limit}.",
    },
  },
  failedImages: {
    about:
      "Problem on the publish screen: images of the vault that could not be read just now. {names} are their file names",
    en: {
      one: "Kushi couldn’t read the image {names}. Close this and try again.",
      other: "Kushi couldn’t read {count} images: {names}. Close this and try again.",
    },
  },
  readingImages: {
    about:
      "On the publish screen, in place of how many images go along, while Kushi reads them; until then “Publish” is off",
    en: "Reading the images…",
  },
  withImages: {
    about:
      "On the publish screen, beside a check mark: how many images are published with the article",
    en: { one: "{count} image goes along.", other: "{count} images go along." },
  },
  titleImages: {
    about:
      "Problem on the publish screen: the heading at the top of the note is sent as the title alone, so an image in it would be lost. {names} are the images’ file names or addresses",
    en: {
      one: "The title has an image, which can’t be published there: {names}. Move it below the title.",
      other:
        "The title has {count} images, which can’t be published there: {names}. Move them below the title.",
    },
  },
  unconverted: {
    about:
      "Problem on the publish screen: files of the vault named in HTML or in a reference-style link, which would not work on the website. {names} are the files; {image} and {link} show how to write an image and a link, as ![[…]] and [[…]]",
    en: {
      one: "The note names {count} file in a way Kushi can’t publish: {names}. Write an image as {image} and a link as {link}.",
      other:
        "The note names {count} files in a way Kushi can’t publish: {names}. Write an image as {image} and a link as {link}.",
    },
  },
  ownPublished: {
    about:
      "Problem on the publish screen: the note has a property “published” with something else than an address in it, as “false”. {property} is that name",
    en: "The note’s property “{property}” says something else than an address, and Kushi would write over it. Rename it or take it out.",
  },
  unreadableProperty: {
    about:
      "Problem on the publish screen: {property} is the name of a property of the note, written in a form of YAML that Kushi does not read",
    en: "Kushi can’t read the note’s property “{property}”. Write its value on one line, or as a plain list.",
  },
  unreadableProperties: {
    about:
      "Problem on the publish screen: the block of properties at the top of the note is broken",
    en: "Kushi can’t read the properties at the top of the note.",
  },
  notSetUp: {
    about: "Problem on the publish screen: the settings were changed elsewhere meanwhile",
    en: "Where to publish isn’t fully set up any more. See the settings.",
  },
  links: {
    about:
      "Warning on the publish screen: links to other notes, which readers of the website cannot open. {names} are the links’ words",
    en: {
      one: "{count} link to a note won’t work on the website and becomes plain text: {names}",
      other: "{count} links to notes won’t work on the website and become plain text: {names}",
    },
  },
  embeds: {
    about:
      "Warning on the publish screen: other notes or files shown inside the note. {names} are their names",
    en: {
      one: "{count} embedded note or file isn’t published, only its name: {names}",
      other: "{count} embedded notes or files aren’t published, only their names: {names}",
    },
  },
  notSent: {
    about:
      "On the publish screen: properties of the note that stay private. {names} are their names",
    en: {
      one: "{count} property isn’t published: {names}",
      other: "{count} properties aren’t published: {names}",
    },
  },
  preview: {
    about: "Heading and accessible name of the part of the publish screen with the whole file",
    en: "What will be public",
  },
  public: {
    about: "Beside the buttons of the publish screen, on a computer",
    en: "This makes it public. You’ll see it once the website has updated.",
  },
  publicBelow: {
    about:
      "Above the button of the publish screen on a phone, where the whole text is below the form",
    en: "This makes it public. Scroll down to see all of it.",
  },
  publish: { about: "Button: makes the article public", en: "Publish" },

  publishing: {
    about: "Notice while it goes on. {note} is the note’s name",
    en: "Publishing “{note}”…",
  },
  publishingImages: {
    about:
      "The same notice where images go along, which takes longer: closing Kushi, or the phone going to sleep, stops it. {note} is the note’s name",
    en: "Publishing “{note}” and its images… Keep Kushi open until it’s done.",
  },
  done: {
    about: "Notice. {note} is the note’s name",
    en: "Published “{note}”. You’ll see it once the website has updated.",
  },
  doneEarlier: {
    about:
      "Notice: an earlier try had worked, though nobody heard of it. {note} is the note’s name",
    en: "“{note}” was already published by an earlier try, as it was then. Nothing was sent again.",
  },
  notWritten: {
    about: "After the notice that a note was published: it was deleted meanwhile, say",
    en: "Kushi couldn’t write the address into the note.",
  },
  already: {
    about: "Notice when “Publish” is chosen. {note} is the note’s name",
    en: "“{note}” is already published.",
  },
  gone: {
    about: "Notice: the publish screen closed, as the note is not there any more",
    en: "The note was moved or deleted elsewhere. Nothing was published.",
  },

  mayBePublished: {
    about:
      "After the reason why a note was not published now: it isn’t known whether an earlier try worked",
    en: "An earlier try may still have published it. Try again to find out.",
  },
  beingPublished: {
    about:
      "Notice: another device publishes the note at this moment, or this one did a moment ago. {note} is the note’s name",
    en: "“{note}” is being published right now. Look again in a minute.",
  },
  unchanged: {
    about: "After the reason why a note was not published",
    en: "The note and the website haven’t changed.",
  },
  notSaved: {
    about: "Reason why a note was not published: its last changes could not be saved",
    en: "Not published: the note’s changes couldn’t be saved first.",
  },
  notOnServer: {
    about: "Reason why a note was not published: its last changes did not get to the Kushi server",
    en: "Not published: the latest changes haven’t reached the Kushi server yet.",
  },
  cannotAsk: {
    about: "Notice when “Publish” is chosen: the Kushi server did not answer",
    en: "Can’t reach the Kushi server, so nothing can be published now.",
  },
  noToken: {
    about: "Reason why a note was not published",
    en: "Not published: there’s no GitHub token yet.",
  },
  anotherRepo: {
    about: "Reason why a note was not published: the settings name another GitHub repo since",
    en: "Not published: the GitHub token is for another repo.",
  },
  tokenRefused: {
    about: "Reason, for publishing and for storing a token",
    en: "GitHub doesn’t accept this token. It may have expired.",
  },
  noWriting: {
    about:
      "Reason, for publishing and for storing a token. “Contents” is the name of a permission on GitHub",
    en: "This GitHub token may not write to the repo. It needs “Contents: Read and write”.",
  },
  noRepo: {
    about: "Reason, for publishing and for storing a token",
    en: "GitHub can’t find the repo, or the token has no access to it.",
  },
  noBranch: {
    about: "Reason, for publishing and for storing a token",
    en: "The repo doesn’t have this branch.",
  },
  protected: {
    about: "Reason why a note was not published: a rule of the repo on GitHub",
    en: "The branch is protected on GitHub and doesn’t take this commit. Allow it in the repo’s rules, or use another branch.",
  },
  busy: {
    about: "Reason why a note was not published",
    en: "Others kept adding to the branch at the same moment.",
  },
  taken: {
    about: "Reason why a note was not published",
    en: "The repo already has a file in that place. Choose another English name.",
  },
  outdated: {
    about: "Reason why a note was not published",
    en: "The note, its images or the settings changed after you saw what would be public. Look at it again first.",
  },
  noImages: {
    about:
      "Reason why a note was not published: an image of it was deleted meanwhile, or this device has it and the server does not",
    en: "The Kushi server doesn’t have all of the note’s images. One was deleted elsewhere, or isn’t synced.",
  },
  imagesFailed: {
    about:
      "Reason why a note was not published: the Kushi server’s storage did not give an image just now, which may work a moment later",
    en: "The Kushi server couldn’t read the note’s images just now.",
  },
  obstacles: {
    about: "Reason why a note was not published",
    en: "The note can’t be published as it is now.",
  },
  limited: {
    about: "Reason, for publishing and for storing a token",
    en: "GitHub got too many requests. Wait a while.",
  },
  unreachable: {
    about: "Reason, for publishing and for storing a token",
    en: "The Kushi server can’t reach GitHub.",
  },
  unsure: {
    about: "Notice: GitHub did not answer to the last step. {note} is the note’s name",
    en: "GitHub didn’t say whether it took “{note}”. Try again in a minute: Kushi checks first, and won’t publish it twice.",
  },
  noAnswer: {
    about: "Notice: the Kushi server did not answer. {note} is the note’s name",
    en: "The Kushi server didn’t say whether “{note}” was published. Try again: Kushi checks first, and won’t publish it twice.",
  },
  openSettings: { about: "Button of a notice", en: "Open settings" },

  published: {
    about: "Button in the top bar of a note that is published, and the title of what it opens",
    en: "Published",
  },
  openArticle: { about: "Button: opens the article on the website", en: "Open the article" },
  copyAddress: { about: "Button: copies the article’s address", en: "Copy address" },
  copied: { about: "Notice once the article’s address is copied", en: "Address copied." },
  notCopied: {
    about: "Notice: the browser did not let Kushi copy the article’s address, {url}",
    en: "Couldn’t copy the address. Copy it from here: {url}",
  },
  noAddress: {
    about:
      "In place of the article’s address, where the note has none that can be opened. {place} is where its file is in the repo",
    en: "The note doesn’t say its address. The file is {place}.",
  },
});
