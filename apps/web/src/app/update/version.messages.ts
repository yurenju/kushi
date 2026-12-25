import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The details of the version that runs (版本), on the settings page, in its dialog and in the corner's panel, and the bar that says there is a newer one. */
export const versionMessages = defineMessages("version", {
  running: {
    about: "{commit} is the version that runs, a short hash like abc1234",
    en: "This version: {commit}",
  },
  noServiceWorker: {
    about: "In place of the latest version, only for who develops Kushi",
    en: "No service worker in development",
  },
  checking: { about: "In place of the latest version while it is asked for", en: "Checking…" },
  unreachable: { about: "In place of the latest version", en: "Can’t get the latest version" },
  upToDate: {
    about: "In place of the latest version when it is the one that runs",
    en: "Up to date",
  },
  downloaded: {
    about: "{commit} is the latest version, a short hash like abc1234, ready to take over",
    en: "Latest version: {commit}, downloaded",
  },
  downloading: {
    about: "{commit} is the latest version, a short hash like abc1234, still on its way",
    en: "Latest version: {commit}, downloading…",
  },
  check: { about: "Button: looks for a newer version", en: "Check for updates" },
  reset: {
    about: "Button, for an app stuck on an old version: asks to confirm, then clears its cache",
    en: "Force reset",
  },
  resetAbout: {
    about: "What that does, asked before it is done",
    en: "Clears Kushi’s cache and reloads. Your notes and settings are not affected.",
  },
  resetConfirm: { about: "Button that does it", en: "Clear and reload" },
  resetFailed: {
    about: "In place of the buttons when the browser refused",
    en: "Can’t clear the cache. Delete this site’s data in the browser’s settings.",
  },
  title: {
    about: "Title of the dialog, and aria-label of the phone’s panel, with all this",
    en: "Version",
  },
  newVersion: {
    about:
      "In a bar at the top while Kushi is in use: a newer version is ready, which one is not known",
    en: "A new version is ready",
  },
  newVersionNamed: {
    about:
      "In a bar at the top while Kushi is in use: a newer version is ready. {commit} is a short hash like abc1234",
    en: "A new version is ready: {commit}",
  },
  update: { about: "Button of that bar: loads the page again in the new version", en: "Update" },
});
