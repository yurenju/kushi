import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Marking in the diagnostic log that something went wrong just now (問題標記), for who looks into it, a coding agent for one. */
export const markProblemMessages = defineMessages("mark-problem", {
  title: { about: "Title of the dialog", en: "Mark a problem" },
  marked: { about: "Title of the dialog once it is done", en: "Problem marked" },
  question: { about: "Name of the box in the dialog", en: "What just happened? (optional)" },
  sentAsIs: {
    about: "Under the box",
    en: "What you write is sent as it is. The content and names of notes are not.",
  },
  mark: { about: "Button of the dialog", en: "Mark" },
  inFile: {
    about: "Under the box, for a vault that is only on this computer",
    en: "This vault is only on this computer, so nothing is sent. You get a diagnostic file to download instead. It has what you write, but no content or names of notes.",
  },
  download: { about: "Button of the dialog, for such a vault", en: "Download the diagnostic file" },
  downloaded: {
    about: "Notice once it is downloaded. {file} is its name",
    en: "Downloaded the diagnostic file “{file}”.",
  },
  code: { about: "aria-label of the code that stands for the problem marked", en: "Code" },
  copy: { about: "Button beside the code", en: "Copy" },
  copied: { about: "The same button once it is copied", en: "Copied" },
  whatNext: {
    about: "Under the code",
    en: "Give the code to your agent, and it can look up what happened around then. Valid for 7 days.",
  },
  waitsOffline: {
    about: "Under the code while offline",
    en: "Offline now. It is sent by itself once connected, and your agent can look it up after that.",
  },
  waits: {
    about: "Under the code when it could not be sent",
    en: "Not sent yet. Kushi will try again, and your agent can look it up once it is sent.",
  },
});
