import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The note list (筆記清單) and the filter chips above it. */
export const noteListMessages = defineMessages("note-list", {
  label: {
    about:
      "aria-label of the list of notes, and the heading a screen reader hears on the phone’s first page",
    en: "Note list",
  },
  today: { about: "Heading of a group: the notes last modified today", en: "Today" },
  yesterday: { about: "Heading of a group: the notes last modified yesterday", en: "Yesterday" },
  past7Days: {
    about: "Heading of a group: the notes last modified in the 7 days before today",
    en: "Past 7 days",
  },
  thisMonth: {
    about: "Heading of a group: the notes last modified earlier this month",
    en: "This month",
  },
  thisYear: {
    about: "Heading of a group: the notes last modified earlier this year",
    en: "This year",
  },
  earlier: {
    about: "Heading of the last group: the notes last modified before this year",
    en: "Earlier",
  },
  modifiedNow: {
    about: "At the end of a note’s row, when it was last modified; as short as can be",
    en: "Just now",
  },
  modifiedMinutes: {
    about: "At the end of a note’s row, how long ago it was last modified; as short as can be",
    en: { one: "{count} min ago", other: "{count} min ago" },
  },
  modifiedHours: {
    about: "At the end of a note’s row, how long ago it was last modified; as short as can be",
    en: { one: "{count} hr ago", other: "{count} hr ago" },
  },
  modifiedYesterday: {
    about: "At the end of a note’s row, when it was last modified",
    en: "Yesterday",
  },
  listing: {
    about: "In place of the notes, or of what is in a folder, while they are read",
    en: "Listing notes…",
  },
  cannotList: {
    about: "In place of the notes, or of what is in a folder: the vault cannot be read",
    en: "Can’t list the notes.",
  },
  none: { about: "In place of the notes: the vault has none", en: "No notes yet." },
  noneHere: {
    about: "In place of the notes: the folder the list is narrowed to has none",
    en: "No notes here.",
  },
  notDownloaded: {
    about: "In place of a note’s first line: its text is not on this device yet",
    en: "Not downloaded yet",
  },
  noText: { about: "In place of a note’s first line: it has none", en: "No text" },
  count: {
    about: "Above the list, at the right: how many notes it has",
    en: { one: "{count} note", other: "{count} notes" },
  },
  all: {
    about:
      "First of the buttons above the list that say which folder it is narrowed to: the whole vault",
    en: "All",
  },
  path: {
    about: "aria-label of the buttons that say which folder the list is narrowed to",
    en: "Current folder",
  },
  topFolders: {
    about: "aria-label of the buttons that narrow the list to one of the vault’s outermost folders",
    en: "Top-level folders",
  },
  subfolders: {
    about:
      "aria-label of the buttons that narrow the list to a folder in the one it is narrowed to",
    en: "Subfolders",
  },
});
