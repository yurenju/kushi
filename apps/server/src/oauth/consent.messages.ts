import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The page that asks the person whether an app may use their vaults. */
export const consentMessages = defineMessages("consent", {
  title: {
    about: "Title of the page, in the browser's tab. {client} is the name the app gives itself",
    en: "Authorize {client}",
  },
  heading: {
    about:
      "Heading of the page: a question the two buttons answer. {client} is the name the app gives itself",
    en: "Let {client} use your vaults?",
  },
  from: {
    about:
      "First line. {domain} is where the app comes from, {host} is where its access goes; both are domains",
    en: "Provided by <strong>{domain}</strong>. Once you authorize it, access is sent to <strong>{host}</strong>.",
  },
  fromNowhere: {
    about: "First line, for an app nobody vouches for. {host} is where its access goes",
    en: "This app registered itself, and its name has not been verified. Once you authorize it, access is sent to <strong>{host}</strong>.",
  },
  loopback: {
    about: "Warning under that: the app is a program on the person's own computer",
    en: "Access goes to a program on your computer. Continue only if you just started signing in from that program.",
  },
  calendar: {
    about: "Line above the choices, for a Kushi app: it gets this too, whatever is chosen under it",
    en: "It can also see the events of the Google Calendar linked to your account, now or later.",
  },
  vaults: { about: "Heading of the first choices", en: "Vaults" },
  allVaults: { about: "The first of them", en: "All vaults, including ones created later" },
  chosenVaults: {
    about: "The second: the vaults are under it, to tick",
    en: "Only the vaults selected here",
  },
  access: { about: "Heading of the next choices", en: "Permission" },
  write: { about: "The first of them", en: "Read and write" },
  read: { about: "The second", en: "Read-only" },
  allow: { about: "Button: the app gets the access and the browser goes back to it", en: "Allow" },
  deny: { about: "Button: the app gets nothing and the browser goes back to it", en: "Deny" },

  failedTitle: {
    about: "Heading of the page in place of the question: it cannot be asked",
    en: "Can’t authorize",
  },
  invalidRequest: {
    about: "Under that heading. {reason} is what is wrong with what the app asked, in English",
    en: "There is a problem with this authorization request: {reason}",
  },
  unknownClient: {
    about: "Under that heading: the document in which the app says what it is cannot be fetched",
    en: "Can’t read this app’s description, so there is no way to tell who it is. Try again later.",
  },
  expiredTitle: {
    about: "Heading of the page in place of the answer to the question",
    en: "This page has expired",
  },
  expired: {
    about: "Under that heading",
    en: "This page was already used, is more than ten minutes old, or was not opened in this browser. Go back to the app and sign in again.",
  },
  unreadableTitle: {
    about: "Heading of the page: what the browser sent is no form",
    en: "Can’t read this answer",
  },
  unreadable: {
    about: "Under that heading",
    en: "What this page sent back is not a form. Go back to the app and sign in again.",
  },
  noVaultTitle: {
    about: "Heading of the page: only selected vaults was chosen, and none was ticked",
    en: "No vault selected",
  },
  noVault: {
    about: "Under that heading",
    en: "Select at least one vault. Go back to the app and sign in again.",
  },
});
