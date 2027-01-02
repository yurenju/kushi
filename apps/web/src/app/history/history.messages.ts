import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The change history of one note: a list of the times it was written in, and what each of them changed. */
export const historyMessages = defineMessages("history", {
  title: {
    about: "Heading of the page that shows what each time of writing changed in one note",
    en: "Change history",
  },
  loading: { about: "In place of the list or of a change, until it is read", en: "Loading…" },
  offline: {
    about: "In place of the list or of a change, when the server cannot be reached",
    en: "The change history cannot be shown offline.",
  },
  failed: {
    about: "In place of the list, when the server failed",
    en: "The change history could not be loaded.",
  },
  versionFailed: {
    about: "In place of a change, when the server failed",
    en: "This change could not be loaded.",
  },
  gone: {
    about: "In place of the list, when the note is no longer where it was",
    en: "There is no note here any more. It may have been deleted, renamed or moved.",
  },
  versionGone: {
    about: "In place of a change, when the address names one the note does not have",
    en: "This change is not in the history of the note.",
  },
  notSaved: {
    about:
      "In place of a change opened from an entry of the activity log, when no version on the server is of it; the list is beside or under it",
    en: "The server has no version from that entry of the activity log. You can choose another from the list.",
  },
  allChanges: { about: "Link under that, to the list", en: "See all changes" },
  range: {
    about:
      "When someone wrote: {from} and {to} are times of day, as “14:18”, with the date before them where the days differ",
    en: "{from}–{to}",
  },
  now: {
    about:
      "In the list, the last time of writing: the note is as that left it. {time}: as “14:18” or “14:18–15:13”",
    en: "{time} (now)",
  },
  moment: {
    about:
      "Heading over what one time of writing changed. {date}: as “January 1”; {time}: as “14:18–15:13”",
    en: "{date}, {time}",
  },
  unknownActor: {
    about: "In place of the name of the device that wrote a version, when the server does not know",
    en: "Unknown device",
  },
  added: {
    about: "How much was written, under a time of writing",
    en: { one: "{count} character added", other: "{count} characters added" },
  },
  deleted: {
    about: "How much was deleted, under a time of writing",
    en: { one: "{count} character deleted", other: "{count} characters deleted" },
  },
  addedAndDeleted: {
    about:
      "Both in one line. {added}: as “12 characters added”; {deleted}: as “3 characters deleted”",
    en: "{added}, {deleted}",
  },
  noDifference: { about: "In place of those, when nothing differs", en: "No difference" },
  onlySpace: {
    about: "In place of those, when only blank lines or spaces differ, which are not counted",
    en: "Only blank lines or spaces differ",
  },
  summary: {
    about:
      "Under the heading over a change. {who}: the device or key; {change}: as “12 characters added”",
    en: "{who} · {change}",
  },
  summarySince: {
    about:
      "The same, while it is compared with the note as it is now. {who}: the device or key; {change}: as “12 characters added”",
    en: "{who} · From then until now: {change}",
  },
  split: {
    about:
      "Button under a time of writing: lists each of the versions saved in it, about one every ten minutes",
    en: { one: "See {count} version", other: "See {count} versions" },
  },
  merge: { about: "The same button, once they are listed: puts them away", en: "Show less" },
  compare: {
    about: "What a screen reader calls the two buttons that choose what a version is compared with",
    en: "Compare",
  },
  withBefore: {
    about: "One of the two: compares with the note as it was before that time of writing",
    en: "With the time before",
  },
  withNow: { about: "The other: compares with the note as it is now", en: "With now" },
  unchanged: {
    about: "Button in place of paragraphs that did not change: shows them",
    en: { one: "{count} paragraph unchanged", other: "{count} paragraphs unchanged" },
  },
  blankAdded: {
    about: "Between two paragraphs, where only blank lines came",
    en: { one: "{count} blank line added", other: "{count} blank lines added" },
  },
  blankDeleted: {
    about: "Between two paragraphs, where only blank lines went",
    en: { one: "{count} blank line deleted", other: "{count} blank lines deleted" },
  },
  showMore: {
    about: "Button under a very long change, of which only the start is shown",
    en: "Show more",
  },
  sayAdded: {
    about:
      "Said by a screen reader only, before words that were added, which then follow; sayEnd comes after them",
    en: "added “",
  },
  sayDeleted: {
    about: "The same, before words that were deleted",
    en: "deleted “",
  },
  sayEnd: { about: "Said by a screen reader only, after those words", en: "”" },
  restore: {
    about:
      "Button over a change: makes the whole note as it was at the end of that time of writing",
    en: "Restore this version",
  },
  restoring: { about: "On that button, while it goes on", en: "Restoring…" },
  cannotRestoreOffline: {
    about: "Why that button is off",
    en: "A version cannot be restored offline.",
  },
  restoreTitle: {
    about: "Title of the dialog that button opens. {moment}: as “January 1, 15:13”",
    en: "Restore the note to how it was on {moment}?",
  },
  restoreText: {
    about: "Text of that dialog",
    en: "The whole note will be as it was then, without anything written since. What it says now stays in the change history, so you can go back to it later.",
  },
  restoreNow: { about: "Button of that dialog", en: "Restore" },
  restored: {
    about: "Notice once it was restored. {name}: the note; {moment}: as “January 1, 15:13”",
    en: "Restored “{name}” to how it was on {moment}.",
  },
  undo: { about: "Button of that notice: brings back what the note said before", en: "Undo" },
  notRestoredChanged: {
    about: "Notice. {name}: the note. The list and the change on the page are read again",
    en: "“{name}” was not restored, because it was changed just now. See what changed, then restore it if you still want to.",
  },
  notRestoredOffline: {
    about: "Notice. {name}: the note",
    en: "“{name}” was not restored, because Kushi is offline.",
  },
  notRestoredFailed: {
    about: "Notice when the server failed. {name}: the note",
    en: "“{name}” could not be restored. Try again.",
  },
  notRestoredGone: {
    about: "Notice. {name}: the note",
    en: "“{name}” was not restored, because the note or that version is no longer there.",
  },
  undoing: {
    about: "Notice while that is undone. {name}: the note",
    en: "Undoing the restore of “{name}”…",
  },
  undone: {
    about: "Notice once it is. {name}: the note",
    en: "“{name}” is back to what it was before.",
  },
  notUndoneChanged: {
    about: "Notice. {name}: the note. The button openHistory is under it",
    en: "“{name}” was left as it is, because it was changed after it was restored. What it said before is in its change history.",
  },
  openHistory: {
    about: "Button of that notice: opens the page with the change history",
    en: "Change history",
  },
  notUndoneOffline: {
    about: "Notice, with a button to try again. {name}: the note",
    en: "“{name}” was not changed back, because Kushi is offline.",
  },
  notUndoneFailed: {
    about: "Notice when the server failed, with a button to try again. {name}: the note",
    en: "“{name}” could not be changed back.",
  },
  notUndoneGone: {
    about: "Notice. {name}: the note",
    en: "“{name}” was not changed back, because the note is no longer where it was.",
  },
  notRestoredUnsent: {
    about: "Notice. {name}: the note",
    en: "“{name}” was not restored, because what was written here is not on the server yet. Try again in a moment.",
  },
  notUndoneUnsent: {
    about: "Notice, with a button to try again. {name}: the note",
    en: "“{name}” was not changed back, because what was written here is not on the server yet.",
  },
});
