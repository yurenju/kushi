import { defineMessages } from "@kushi/core/lib/i18n/index.ts";

/** The server's pages for passkeys: registering one, signing in, and the account page. */
export const pagesMessages = defineMessages("pages", {
  setupTitle: {
    about: "Heading and title of the page that registers the first passkey; also its button",
    en: "Register a passkey",
  },
  setupAbout: {
    about: "Under that heading. The person opened an address the deploy wizard gave them",
    en: "Use this address to register a passkey for this Kushi server. The address works only once. After that, you sign in with the passkey.",
  },
  setupDomain: {
    about: "Under that, in small type",
    en: "The passkey is tied to this domain. If you change the domain later, use the deploy wizard to register again.",
  },

  loginTitle: { about: "Title of the sign-in page, in the browser's tab", en: "Sign in" },
  loginHeading: { about: "Heading of the sign-in page", en: "Sign in to Kushi" },
  loginAbout: {
    about: "Under that heading",
    en: "Use a passkey for this server. There is no account name to type.",
  },
  login: { about: "Button: the browser asks for the passkey", en: "Sign in with a passkey" },

  accountTitle: { about: "Heading and title of the account page", en: "Account" },
  onlyPasskey: {
    about: "Notice at the top of the account page, while the account has a single passkey",
    en: "Register one more passkey, on another device or in another passkey manager. If you lose every passkey, only the deploy wizard can get you back in.",
  },
  accountName: { about: "Label of the field with the account's name", en: "Account name" },
  rename: { about: "Button beside that field: saves the new name", en: "Rename" },
  renameAbout: {
    about: "Under that field, in small type",
    en: "The name already saved in your passkey manager does not change with it.",
  },

  passkeys: { about: "Heading of the list of the account's passkeys", en: "Passkeys" },
  weak: {
    about: "Beside a passkey, a small label: its key is one of the weaker kinds",
    en: "Weaker",
  },
  weakTitle: {
    about: "Tooltip of that label",
    en: "Uses a 256-bit curve. Replace it with a stronger passkey later.",
  },
  weakAbout: {
    about: "Under the list, when a passkey in it has that label",
    en: "Passkeys marked “Weaker” use a 256-bit curve. Register a stronger passkey later, then revoke the weaker one.",
  },
  passkeyUsed: {
    about:
      "Under a passkey. {created} and {used} are dates with times: when it was registered, and the last sign-in with it",
    en: "Registered {created} · Last sign-in {used}",
  },
  passkeyNotUsed: {
    about: "Under a passkey nobody has signed in with. {created} is a date with a time",
    en: "Registered {created} · Not used to sign in yet",
  },
  revoke: {
    about: "Button at the right of a passkey or an authorized app: it stops working at once",
    en: "Revoke",
  },
  lastPasskey: {
    about: "Tooltip of the disabled button that would revoke the only passkey",
    en: "You can’t revoke your last passkey",
  },
  revokeAbout: {
    about: "Under the list of passkeys, in small type",
    en: "Revoking a passkey signs out every browser that signed in with it, even if it’s this one.",
  },
  addPasskey: {
    about: "Button under the list: the browser makes one more passkey",
    en: "Add a passkey",
  },

  firstVault: { about: "Heading, while the account has no vault", en: "Create your first vault" },
  firstVaultApp: {
    about: "Under it. <app> links to the app on this server; {origin} is the server's address",
    en: "Open the <app>Kushi app</app> and connect to this server to create your first vault. If this server does not come with the app, connect to <code>{origin}</code> from any Kushi app instead.",
  },
  firstVaultFolder: {
    about:
      "Under that: for someone who has a folder of notes already. Offline access… and Sync to a folder on this computer are the names of a menu item and a choice in the app, as translations/<language>/web/offline-access.json has them",
    en: "If you already have a folder of notes, create an empty vault, then drag the folder to the sidebar to import it. To keep the folder and the vault in sync, open “Offline access…” in Chrome or Edge on a computer and choose “Sync to a folder on this computer”.",
  },

  grants: {
    about: "Heading of the list of apps the person has let use their vaults",
    en: "Authorized apps",
  },
  noGrants: { about: "In place of the list while it is empty", en: "No apps are authorized yet." },
  grantsAbout: {
    about: "Under that heading",
    en: "These apps can reach your vaults. Once revoked, an app has to sign in again before it can.",
  },
  grantWrite: {
    about: "Under an app: it may read and write. {created} is a date with a time",
    en: "Read and write · Authorized {created}",
  },
  grantRead: {
    about: "Under an app: it may only read. {created} is a date with a time",
    en: "Read-only · Authorized {created}",
  },
  grantWriteOn: {
    about:
      "Like grantWrite, {created} too. {device} is where the person authorized it, as browserOn has it",
    en: "Read and write · Authorized {created} from {device}",
  },
  grantReadOn: {
    about:
      "Like grantRead, {created} too. {device} is where the person authorized it, as browserOn has it",
    en: "Read-only · Authorized {created} from {device}",
  },
  browserOn: {
    about:
      "Where an app was authorized, in place of {device} in the lines above. {browser} is such as Chrome, {system} such as macOS",
    en: "{browser} on {system}",
  },
  grantUsed: { about: "Last line of an app. {used} is a date with a time", en: "Last used {used}" },
  grantNotUsed: {
    about: "Last line of an app that has not been used since Kushi keeps track",
    en: "No use recorded yet",
  },
  signedInBrowsers: {
    about:
      "Heading at the bottom of the account page, over the two buttons that end sign-ins on the server's pages",
    en: "Signed-in browsers",
  },
  signedInBrowsersAbout: {
    about:
      "Under that heading, in small type. This page is the account page; the apps are those in the list “Authorized apps” above",
    en: "A browser signed in here can open this page for up to 7 days. Signing out doesn’t affect authorized apps; revoke those above.",
  },
  logoutOthers: {
    about: "Button: ends the sign-in on the server's pages in every browser but this one, at once",
    en: "Sign out all other browsers",
  },
  logout: {
    about:
      "Button at the bottom of the account page: ends the sign-in on the server's pages in this browser",
    en: "Sign out",
  },
});
