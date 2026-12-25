import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** Problems the server answers its own pages with, shown in the line at the bottom of the page. */
export const authRoutesMessages = defineMessages("auth-routes", {
  otherOrigin: {
    about: "A request that did not come from the server's own pages",
    en: "Only requests from this server’s own pages are accepted.",
  },
  invalidCode: {
    about: "The address for registering a passkey cannot be used",
    en: "This setup address has already been used, or isn’t correct.",
  },
  notRegistration: {
    about: "The browser sent something else than a new passkey",
    en: "This isn’t a response that registers a passkey.",
  },
  notSignIn: {
    about: "The browser sent something else than a sign-in with a passkey",
    en: "This isn’t a response that signs in with a passkey.",
  },
  passkeyFailed: {
    about: "{reason} is what exactly did not check out, in English",
    en: "The passkey could not be verified: {reason}",
  },
  unknownPasskey: {
    about: "Signing in with a passkey the server does not have",
    en: "This passkey isn’t registered on this server.",
  },
  signInFirst: { about: "The sign-in has ended since the page was opened", en: "Sign in first." },
  nameTaken: {
    about: "Renaming the account",
    en: "Another account on this server already has this name.",
  },
  accountNameLength: {
    about: "Renaming the account. {max} is a number",
    en: "An account name has 1 to {max} characters.",
  },
  noPasskey: {
    about: "Revoking a passkey that is not there",
    en: "This account doesn’t have this passkey.",
  },
  lastPasskey: { about: "Revoking the only passkey", en: "You can’t revoke your last passkey." },
  noGrant: {
    about: "Revoking an app that is not authorized",
    en: "This account hasn’t authorized this app.",
  },
  noRoute: { about: "An address the server does not have", en: "There is nothing at this path." },

  keyNameLength: {
    about: "Creating or renaming an integration key. {max} is a number",
    en: "An integration key’s name has 1 to {max} characters.",
  },
  noVault: { about: "Creating an integration key", en: "This account doesn’t have this vault." },
  alreadyExpired: {
    about: "Creating an integration key",
    en: "The expiration date has to be today or later.",
  },
  onlyRename: {
    about: "Changing anything else of an integration key",
    en: "Once created, an integration key can only be renamed.",
  },
  noKey: {
    about: "Renaming or revoking an integration key that is not there",
    en: "This account doesn’t have this integration key.",
  },
  keyIncomplete: {
    about: "Creating an integration key without all it needs",
    en: "An integration key needs a name, at least one vault and at least one thing it can do.",
  },
  keyExpiry: {
    about: "Creating an integration key: what was sent as its expiration is not a time",
    en: "The expiration has to be the end of a day, or not set.",
  },
  keyReach: {
    about: "Creating an integration key: what was sent as its reach is none of the three there are",
    en: "The reach is a whole vault, a folder or a single file.",
  },
  keyOneVault: {
    about: "Creating an integration key for a folder or a file, with several vaults",
    en: "To limit the key to a folder or a single file, select a single vault.",
  },
  keyPath: {
    about: "Creating an integration key for a folder or a file",
    en: "The path has to be one in the vault, such as 00-inbox/pebble.md.",
  },
});
