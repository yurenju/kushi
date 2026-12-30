import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Google Calendar on the account page: linking a Google account, and choosing its calendars. */
export const googleMessages = defineMessages("google", {
  title: { about: "Heading of the section. The name of Google's product", en: "Google Calendar" },
  unset: {
    about: "Under it, while the server has no Google client. A command follows",
    en: "This server isn’t set up for Google Calendar yet. In the repo you deployed Kushi from, run:",
  },
  unsetAbout: {
    about: "Under that command, in small type. Client ID and client secret are Google's terms",
    en: "It helps you create a client in Google Cloud, then stores its client ID and secret in Cloudflare. Reload this page when it is done.",
  },
  about: {
    about: "Under the heading, before a Google account is linked. Day, week and month are views",
    en: "Show events from Google Calendar in the day, week and month views. Kushi only reads them and never changes your calendars.",
  },
  connect: { about: "Button: goes to Google to sign in", en: "Connect Google Calendar" },
  connectAbout: {
    about: "Under that button, in small type",
    en: "You sign in and agree at Google, then come back to this page.",
  },
  connectedAbout: {
    about: "Under the heading, once a Google account is linked",
    en: "Kushi only reads your events and never changes your calendars. Every vault on this server shows them.",
  },
  connected: {
    about: "Under the address of the Google account. {connected} is a date with a time",
    en: "Connected {connected}",
  },
  disconnect: {
    about: "Button at the right of the Google account: Kushi forgets it",
    en: "Disconnect",
  },
  calendars: { about: "Heading of the calendars to tick", en: "Calendars to show" },
  unavailable: {
    about: "In place of the calendars, when Google does not answer",
    en: "Your calendars can’t be read right now. Your choices are kept. Reload this page to try again.",
  },
  ended: {
    about: "Notice above the Google account, once Google no longer accepts the link",
    en: "Google no longer accepts this connection. Reconnect to update your events. Your choice of calendars is kept.",
  },
  lastRead: {
    about: "Under the address of the Google account then. {read} is a date with a time",
    en: "Events last read {read}",
  },
  neverRead: { about: "The same, when they never were", en: "Events not read yet" },
  reconnect: { about: "Button: goes to Google to sign in again", en: "Reconnect" },

  expired: {
    about: "Notice back from Google: it took too long, or the address was used before",
    en: "This sign-in is no longer valid, so nothing was changed. Try again.",
  },
  cancelled: {
    about: "Notice back from Google, after the person cancelled there",
    en: "You cancelled at Google, so nothing was changed.",
  },
  scopes: {
    about:
      "Notice back from Google: the person left out one of the two permissions. Google shows each with a checkbox",
    en: "Kushi needs two permissions: to see your list of calendars, and to see the events in them. At least one was left out, so nothing was connected. Try again and select both.",
  },
  client: {
    about: "Notice back from Google: it does not accept this server's client. {command} is code",
    en: "Google doesn’t accept this server’s client ID and secret. Run {command} again to replace them.",
  },
  api: {
    about: "Notice: a setting at Google is missing. Google Calendar API is the name of it",
    en: "The Google Calendar API isn’t enabled in this server’s Google Cloud project. Enable it, wait a few minutes, then try again.",
  },
  failed: {
    about: "Notice back from Google: it did not answer, or not as expected",
    en: "Google couldn’t finish the connection, so nothing was changed. Try again later.",
  },
  disconnectedHere: {
    about:
      "Notice after disconnecting. <page> links to the page of the person's Google account that lists apps",
    en: "Disconnected, and this server has deleted what it kept. Google couldn’t be told, though. Remove Kushi’s access yourself on <page>your Google Account page</page>.",
  },

  notSetUp: {
    about: "Problem: connecting while the server has no Google client",
    en: "This server isn’t set up for Google Calendar.",
  },
  notConnected: {
    about: "Problem: choosing a calendar after disconnecting, such as in another tab",
    en: "No Google account is connected. Reload the page.",
  },
  badChoice: {
    about: "Problem: choosing a calendar with what is no calendar",
    en: "Name a calendar, and whether to show it.",
  },
});
