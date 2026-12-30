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
  updateOffline: {
    about:
      "Small print at the end of a note’s menu, why “Update the article on the website…” is off",
    en: "Can’t update while offline",
  },
  updateFirstSync: {
    about:
      "Small print at the end of a note’s menu, why “Update the article on the website…” is off: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t update until the sync is done",
  },
  updateUnsynced: {
    about:
      "Small print at the end of a note’s menu, why “Update the article on the website…” is off",
    en: "Can’t update: this note isn’t synced",
  },
  beingSent: {
    about:
      "Small print at the end of a note’s menu, why “Update the article on the website…” and “Unpublish…” are off: one of them goes on",
    en: "This article is being updated or taken down",
  },
  unpublishOffline: {
    about: "Small print, in a note’s menu and under “Published”, why “Unpublish…” is off",
    en: "Can’t unpublish while offline",
  },
  unpublishFirstSync: {
    about:
      "Small print, in a note’s menu and under “Published”, why “Unpublish…” is off: the vault’s first sync to a folder on this computer goes on",
    en: "Can’t unpublish until the sync is done",
  },
  unpublishUnsynced: {
    about: "Small print, in a note’s menu and under “Published”, why “Unpublish…” is off",
    en: "Can’t unpublish: this note isn’t synced",
  },

  title: {
    about: "Title of the publish screen. {site} is the website’s host, as example.com",
    en: "Publish to {site}",
  },
  updateTitle: {
    about:
      "Title of the publish screen for a note that is published already: what is sent takes the place of what the website has",
    en: "Update the article on the website",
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
  badPlace: {
    about:
      "Problem on the screen for updating an article: the note’s property {property} names a file that is no article, {place}",
    en: "The note’s property “{property}” says {place}, which isn’t an article Kushi can update.",
  },
  unknownValue: {
    about:
      "Problem on the screen for updating an article: the property {property}, set up after it was published, is made of the day or the English name it was published with, and Kushi doesn’t know those",
    en: "Kushi doesn’t know which day or name this article was published with, so it can’t fill in “{property}”. Write that property in the note.",
  },
  notSetUp: {
    about: "Problem on the publish screen: the settings were changed elsewhere meanwhile",
    en: "Where to publish isn’t fully set up any more. See the settings.",
  },
  otherTitle: {
    about:
      "Warning on the publish screen, and under “Published”: the first line of the note is a heading that is not the article’s title. {title} is the title that is sent, {property} the name of the note’s property it is from, {heading} the heading",
    en: "The title that’s sent is “{title}”, from the property “{property}”. The heading “{heading}” isn’t sent.",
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
  updateAbout: {
    about: "Beside the button of the screen for updating an article",
    en: "Its address and date stay. You’ll see the change once the website has updated.",
  },
  publish: { about: "Button: makes the article public", en: "Publish" },
  update: {
    about: "Button: puts the note as it is now in place of the article on the website",
    en: "Update",
  },

  publishing: {
    about: "Notice while it goes on. {note} is the note’s name",
    en: "Publishing “{note}”…",
  },
  publishingImages: {
    about:
      "The same notice where images go along, which takes longer: closing Kushi, or the phone going to sleep, stops it. {note} is the note’s name",
    en: "Publishing “{note}” and its images… Keep Kushi open until it’s done.",
  },
  updating: {
    about: "Notice while an article is updated. {note} is the note’s name",
    en: "Updating “{note}”…",
  },
  updatingImages: {
    about:
      "The same as “Publishing … and its images”, for an article that is updated. {note} is the note’s name",
    en: "Updating “{note}” and its images… Keep Kushi open until it’s done.",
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
  updated: {
    about: "Notice. {note} is the note’s name",
    en: "Updated “{note}”. You’ll see it once the website has updated.",
  },
  updatedEarlier: {
    about:
      "Notice: an earlier try to update had worked, though nobody heard of it. {note} is the note’s name",
    en: "“{note}” was already updated by an earlier try, as it was then. Nothing was sent again.",
  },
  unchangedInRepo: {
    about: "Notice after “Update”: the repo had just this already. {note} is the note’s name",
    en: "The repo already has “{note}” as it is now. Nothing was sent.",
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
    en: "The note was moved or deleted elsewhere. Nothing was sent.",
  },

  mayBePublished: {
    about:
      "After the reason why a note was not published or updated now: it isn’t known whether an earlier try worked",
    en: "An earlier try may still have worked. Try again to find out.",
  },
  beingPublished: {
    about:
      "Notice: another device publishes, updates or unpublishes the article at this moment, or this one did a moment ago. {note} is the note’s name",
    en: "GitHub is working on “{note}” right now. Look again in a minute.",
  },
  unchanged: {
    about: "After the reason why a note was not published",
    en: "The note and the website haven’t changed.",
  },
  notSaved: {
    about: "Reason why a note was not published: its last changes could not be saved",
    en: "Nothing was sent: the note’s changes couldn’t be saved first.",
  },
  notOnServer: {
    about: "Reason why a note was not published: its last changes did not get to the Kushi server",
    en: "Nothing was sent: the latest changes haven’t reached the Kushi server yet.",
  },
  cannotAsk: {
    about:
      "Notice when “Publish” or “Update the article” is chosen: the Kushi server did not answer",
    en: "Can’t reach the Kushi server. Try again later.",
  },
  noToken: {
    about: "Reason why a note was not published",
    en: "Nothing was sent: there’s no GitHub token yet.",
  },
  anotherRepo: {
    about: "Reason why a note was not published: the settings name another GitHub repo since",
    en: "Nothing was sent: the GitHub token is for another repo.",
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
  cannotUpdate: {
    about:
      "Notice when “Update the article” is chosen: the Kushi server is from before Kushi could do this",
    en: "Your Kushi server is too old to update articles. Update the server first.",
  },
  changedElsewhere: {
    about:
      "Reason why an article was not updated, when the question whether to replace it could not be asked",
    en: "The article isn’t as Kushi last sent it to GitHub. Try again to choose whether to replace it.",
  },
  changedMeanwhile: {
    about:
      "Notice in place of the question whether to replace the article, while another note is open. {note} is the note’s name",
    en: "“{note}” isn’t updated yet: the article isn’t as Kushi last sent it to GitHub.",
  },
  chooseReplace: {
    about: "Button of that notice: asks whether to replace the article",
    en: "Choose whether to replace it…",
  },
  occupied: {
    about:
      "Reason why an article was not updated: files that Kushi did not put into the repo are where new images, or the article, would go. {names} are where they are",
    en: {
      one: "The repo has a file of its own where this would go: {names}. Kushi won’t replace it. Rename the image in the note.",
      other:
        "The repo has {count} files of its own where these would go: {names}. Kushi won’t replace them. Rename the images in the note.",
    },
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
    en: "GitHub didn’t say whether it took “{note}”. Try again in a minute: Kushi checks first, and won’t send it twice.",
  },
  noAnswer: {
    about: "Notice: the Kushi server did not answer. {note} is the note’s name",
    en: "The Kushi server didn’t say whether it sent “{note}”. Try again: Kushi checks first, and won’t send it twice.",
  },
  openSettings: { about: "Button of a notice", en: "Open settings" },
  replaceTitle: {
    about:
      "Title of a dialog when an article is updated whose files in the repo are not as Kushi left them. {note} is the note’s name",
    en: "Replace “{note}” on GitHub?",
  },
  changedText: {
    about: "In that dialog. {repo} is the GitHub repo, as owner/name; the files are listed below",
    en: "These files in {repo} were changed or deleted after Kushi last sent them. Updating replaces them with Kushi’s version:",
  },
  unknownText: {
    about:
      "In that dialog, when Kushi has no record of what it last sent. {repo} is the GitHub repo, as owner/name; the files are listed below",
    en: "Kushi has no record of what it sent to {repo} before, so it can’t tell whether these files were changed. Updating replaces them:",
  },
  goneTitle: {
    about:
      "Title of a dialog when an article is updated and its file is not in the repo any more. {note} is the note’s name",
    en: "Put “{note}” back on the website?",
  },
  goneText: {
    about: "In that dialog. {repo} is the GitHub repo, as owner/name; the files are listed below",
    en: "{repo} doesn’t have this article. It may have been deleted or moved there, or published to another repo.",
  },
  replace: {
    about: "Red button of a dialog: puts Kushi’s version in place of the files in the repo",
    en: "Replace",
  },
  putBack: {
    about: "Red button of a dialog: puts the article into the repo again",
    en: "Put it back",
  },

  unpublishTitle: {
    about:
      "Title of the dialog that asks before an article is taken off the website. {note} is the note’s name, {site} the website’s host, as example.com",
    en: "Take “{note}” off {site}?",
  },
  unpublishTitleNoSite: {
    about:
      "The same title, where the note does not say the article’s address. {note} is the note’s name",
    en: "Take “{note}” off the website?",
  },
  unpublishText: {
    about:
      "In that dialog. {folder} is where the article is in the GitHub repo, a folder that is deleted whole",
    en: "The address will stop working. All of {folder} is deleted, translations too. The note in Kushi stays.",
  },
  unpublishHistory: {
    about: "In that dialog, after the text before: what is deleted can still be read on GitHub",
    en: "It can still be seen in the history on GitHub.",
  },
  unpublishNothing: {
    about:
      "In that dialog in place of both, where the article’s own file is not in the repo any more. {folder} is where it was, {repo} the GitHub repo, as owner/name. The note’s “published” and “published_to” properties are removed",
    en: "{repo} doesn’t have this article in {folder}. It may have been deleted or moved there, or published to another repo. Unpublishing deletes nothing there. It only clears the note, so that it can be published again.",
  },
  unpublishOthers: {
    about:
      "Warning in that dialog, over a list of the {count} files. Most often they are translations",
    en: {
      one: "{count} file there was not sent by Kushi and is deleted too:",
      other: "{count} files there were not sent by Kushi and are deleted too:",
    },
  },
  unpublishUnknown: {
    about:
      "The same warning, where Kushi has no record of what it sent: the list has all {count} files of the folder",
    en: {
      one: "Kushi has no record of what it sent there. This {count} file is deleted:",
      other: "Kushi has no record of what it sent there. These {count} files are deleted:",
    },
  },
  unpublishChanged: {
    about:
      "In that dialog when it asks again: a file was added or changed there after the person agreed",
    en: "The folder changed just now. Nothing was deleted yet.",
  },
  unpublishLooking: {
    about: "In that dialog, while Kushi asks GitHub which files would be deleted",
    en: "Looking at what’s in the repo…",
  },
  unpublishNow: {
    about: "Red button of that dialog: takes the article off the website",
    en: "Unpublish",
  },
  unpublishing: {
    about: "Notice while it goes on. {note} is the note’s name",
    en: "Taking “{note}” off the website…",
  },
  unpublished: {
    about: "Notice. {note} is the note’s name",
    en: "Unpublished “{note}”. It’s gone once the website has updated.",
  },
  unpublishedEarlier: {
    about:
      "Notice: an earlier try to unpublish had worked, though nobody heard of it. {note} is the note’s name",
    en: "“{note}” was already unpublished by an earlier try. Nothing was sent again.",
  },
  notCleared: {
    about:
      "After either of those notices: the note was deleted meanwhile, so it still says that it is published",
    en: "Kushi couldn’t clear the note.",
  },
  notPublished: {
    about: "Notice when “Unpublish” is chosen. {note} is the note’s name",
    en: "“{note}” isn’t published any more.",
  },
  unpublishAgain: {
    about: "Notice in place of asking again, while another note is open. {note} is the note’s name",
    en: "“{note}” isn’t unpublished yet: its folder in the repo changed just now.",
  },
  unpublishLook: {
    about: "Button of that notice: asks again, with what is there now",
    en: "Look at it again…",
  },
  unpublishOutdated: {
    about: "Reason why an article was not taken down: another device changed or moved the note",
    en: "The note or the settings were changed elsewhere just now.",
  },
  unpublishBadPlace: {
    about:
      "Reason why an article was not taken down: the note’s property names a file at the top of the repo, or among those GitHub runs. “published_to” is the property’s name",
    en: "The note’s property “published_to” names a place that isn’t an article’s own folder.",
  },
  unpublishOtherArticles: {
    about:
      "Reason why an article was not taken down: the folder that would be deleted has other folders in it, or files like the article’s own. {names} are some of them",
    en: "The article’s folder also has files that may be of other articles: {names}. Kushi won’t delete it. Take this article out in the repo, then unpublish it again.",
  },
  unpublishTooMany: {
    about: "Reason why an article was not taken down",
    en: "The article’s folder has more than 500 files, too many for one article. Kushi won’t delete it. Take the article out in the repo, then unpublish it again.",
  },
  unpublishLastFiles: {
    about:
      "Reason why an article was not taken down: the repo would have no files left, which GitHub refused",
    en: "The repo has no other files, and GitHub doesn’t take a repo without any. Add another file there first, such as a README.",
  },
  unpublishUnsure: {
    about:
      "Notice: GitHub did not answer to the last step of taking an article down, or of an earlier try to publish it. {note} is the note’s name",
    en: "GitHub didn’t say how the last try for “{note}” ended. Try again in a minute: Kushi checks first.",
  },
  unpublishNoAnswer: {
    about:
      "Notice: the Kushi server did not answer whether the article was taken down. {note} is the note’s name",
    en: "The Kushi server didn’t say whether “{note}” was taken down. Try again: Kushi checks first.",
  },
  unpublish: {
    about: "Button under “Published”: asks, then takes the article off the website",
    en: "Unpublish…",
  },

  published: {
    about: "Button in the top bar of a note that is published, and the title of what it opens",
    en: "Published",
  },
  hasChanges: {
    about:
      "Button in the top bar in place of “Published”, and the title of what it opens: the note was changed, and the website has the old one",
    en: "Changes not on the website",
  },
  updateArticle: {
    about: "Button there: shows what would be public, then updates the article",
    en: "Update…",
  },
  publishedOn: {
    about:
      "Under “Published”, before one of the next two. {date} is the day it was first published",
    en: "Published {date}.",
  },
  changedSince: {
    about: "Under “Changes not on the website”",
    en: "It was changed after it was last sent. The website still has the old one.",
  },
  notChanged: {
    about: "Under “Published”: the note is as it was last sent",
    en: "No changes since it was last sent.",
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
