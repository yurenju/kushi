// The server's own pages for passkeys: /setup, /login and /account. Plain
// HTML from the Worker with a small inline script, so they work without the
// app's static files (a server deployed without the app has them too).
import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import type { Env } from "../env.ts";
import { googleClient } from "../google/api.ts";
import { GOOGLE_SCRIPT, googleSection } from "../google/google-page.ts";
import { linkView } from "../google/linking.ts";
import { accountGrants, type GrantView } from "../oauth/grants.ts";
import { type AccountView, MAX_NAME_LENGTH, type PasskeySummary } from "./account-object.ts";
import { accounts, currentAccount } from "./session.ts";
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import type { KeyView } from "../access/integration-keys.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { browserIn } from "@kushi/core/sync/device-name.ts";
import { element, escape, type Html } from "./html.ts";
import { KEYS_SCRIPT, keysMissingTargets, keysSection } from "./integration-keys-page.ts";
import { inLanguage, type Interface, interfaceOf } from "./language.ts";
import { scriptTexts, written } from "./page-script.ts";
import { pagesMessages } from "./pages.messages.ts";

// The design system's tokens (apps/web/src/app/styles/tokens.css) these
// pages use, copied: the server cannot reach the app's built CSS.
const STYLE = `
:root {
  color-scheme: light dark;
  --paper: light-dark(#edebe7, #262626);
  --paper-raised: light-dark(#f4f3f1, #2c2c2c);
  --label: light-dark(#dbd9d5, #303030);
  --ink: light-dark(#363431, #d1d1d1);
  --ink-quote: light-dark(#565451, #c2c2c2);
  --ink-muted: light-dark(#757370, #999999);
  --line: light-dark(#d7d5d1, #363636);
  --line-strong: light-dark(#c5c3bf, #4a4a4a);
  --focus-ring: light-dark(#44638a, #87a6cc);
  --warn: light-dark(#8a5a00, #e0b45c);
  --warn-soft: light-dark(#f6ead2, #33291a);
  --danger: light-dark(#a3332a, #ef8f83);
  --font-sans:
    "Kushi CJK Punct Sans", "Inter Variable", "Kushi Emoji", "Noto Sans TC Variable",
    "Noto Sans SC Variable", "Noto Sans JP Variable", "Kushi Symbols", "Twemoji", sans-serif;
  --font-mono:
    "JetBrains Mono Variable", "Kushi Emoji", "Noto Sans TC Variable", "Noto Sans SC Variable",
    "Noto Sans JP Variable", "Kushi Symbols", "Twemoji", monospace;
  --font-ui: var(--font-sans);
  --ui-body: 400 13px/20px var(--font-ui);
  --ui-section: 400 12px/16px var(--font-ui);
  --ui-touch: 400 16px/24px var(--font-ui);
  --note-size: 16px;
  --note-body: 350 var(--note-size) / round(1.7em, 1px) var(--font-sans);
  --note-h1: 700 calc(1.6 * var(--note-size)) / round(1.3em, 1px) var(--font-sans);
  --note-h2: 700 calc(1.3 * var(--note-size)) / round(1.3em, 1px) var(--font-sans);
}
:root:lang(ja) {
  --font-sans:
    "Kushi CJK Punct Sans", "Inter Variable", "Kushi Emoji", "Noto Sans JP Variable",
    "Noto Sans TC Variable", "Noto Sans SC Variable", "Kushi Symbols", "Twemoji", sans-serif;
  --font-mono:
    "JetBrains Mono Variable", "Kushi Emoji", "Noto Sans JP Variable", "Noto Sans TC Variable",
    "Noto Sans SC Variable", "Kushi Symbols", "Twemoji", monospace;
}
:root:lang(en) {
  --font-ui:
    "Inter Variable", "Kushi Emoji", "Noto Sans TC Variable", "Noto Sans SC Variable",
    "Noto Sans JP Variable", "Kushi Symbols", "Twemoji", sans-serif;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font: var(--note-body);
  text-autospace: normal;
  overflow-wrap: anywhere;
}
main { max-width: 36em; margin: 0 auto; padding: 48px 24px; }
h1 { font: var(--note-h1); margin: 0 0 16px; }
h2 { font: var(--note-h2); margin: 48px 0 12px; }
p { margin: 0 0 16px; }
.muted { font: var(--ui-body); color: var(--ink-muted); }
button {
  font: var(--ui-body);
  min-height: 32px;
  padding: 4px 12px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: transparent;
  color: var(--ink-muted);
  cursor: pointer;
  flex-shrink: 0;
  white-space: nowrap;
}
button:hover:not(:disabled) { background: var(--label); color: var(--ink); }
button:disabled { cursor: default; opacity: 0.5; }
button.primary { background: var(--ink); border-color: var(--ink); color: var(--paper); }
button.primary:hover:not(:disabled) { background: var(--ink); color: var(--paper); }
button.danger { color: var(--danger); border-color: var(--danger); }
:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
input {
  font: var(--ui-body);
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  background: var(--paper-raised);
  color: var(--ink);
}
form.inline:not([hidden]) { display: flex; gap: 8px; align-items: end; flex-wrap: wrap; }
label { display: grid; gap: 4px; font: var(--ui-section); color: var(--ink-muted); }
ul.passkeys, ul.grants, ul.keys { list-style: none; margin: 0 0 16px; padding: 0; border-top: 1px solid var(--line); }
ul.passkeys li, ul.grants li, ul.keys li {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
/* Two buttons beside the text: on a phone, long ones go under it (Japanese). */
ul.keys li { flex-wrap: wrap; }
ul.keys li > :first-child { flex: 1 1 200px; }
.passkey-name, .grant-name, .key-name { font: var(--ui-body); color: var(--ink); }
.passkey-meta, .grant-meta, .key-meta { font: var(--ui-section); color: var(--ink-muted); }
.key-meta.warn, .grant-meta.warn { color: var(--warn); }
.key-actions { display: flex; gap: 8px; flex-shrink: 0; }
.key-rename { margin: 4px 0; }
.nested { padding-inline-start: 24px; }
.hint { font: var(--ui-section); color: var(--ink-quote); margin: 0; }
.path-field:not([hidden]) { display: grid; gap: 4px; padding-inline-start: 24px; }
.path-field input { font-family: var(--font-mono); }
label.choice:has(input:disabled) { color: var(--ink-muted); opacity: 0.6; }
form.card:not([hidden]) {
  background: var(--paper-raised);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 24px;
  display: grid;
  gap: 20px;
}
form.card fieldset { margin: 0; }
.card-title { font: var(--ui-body); font-weight: 600; color: var(--ink); }
.key-shown { display: flex; gap: 8px; align-items: center; margin: 0 0 12px; }
.key-shown code {
  flex: 1;
  min-width: 0;
  background: var(--paper-raised);
  border: 1px solid var(--line-strong);
  border-radius: 6px;
  padding: 8px 10px;
  overflow-wrap: anywhere;
}
.weak {
  font: var(--ui-section);
  color: var(--warn);
  border: 1px solid var(--warn);
  border-radius: 3px;
  padding: 0 4px;
  margin-inline-start: 4px;
}
.notice {
  font: var(--ui-body);
  color: var(--ink);
  background: var(--warn-soft);
  border: 1px solid var(--warn);
  border-radius: 6px;
  padding: 12px;
  margin: 0 0 16px;
}
[role="status"]:empty { display: none; }
[role="status"] { font: var(--ui-body); color: var(--ink-quote); margin: 16px 0 0; }
footer { margin-top: 48px; }
fieldset { border: 0; padding: 0; margin: 0 0 24px; display: grid; gap: 8px; }
legend { font: var(--ui-section); color: var(--ink-muted); padding: 0; margin-bottom: 8px; }
label.choice { display: flex; gap: 8px; align-items: center; font: var(--ui-body); color: var(--ink); }
label.choice.nested { padding-inline-start: 24px; }
input[type="radio"], input[type="checkbox"] { accent-color: var(--ink); min-height: auto; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
a { color: inherit; text-decoration: underline; text-decoration-color: var(--line-strong); text-underline-offset: 2px; }
code { font-family: var(--font-mono); font-size: 0.88em; }
pre {
  font: var(--ui-body);
  background: var(--paper-raised);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 12px;
  margin: 0 0 16px;
  overflow-x: auto;
}
pre code { font-size: inherit; white-space: pre; }
@media (width < 720px) { main { padding: 24px 16px; } }
@media (pointer: coarse) {
  button { font: var(--ui-touch); min-height: 44px; padding-inline: 16px; }
  input:not([type="radio"], [type="checkbox"]) { font: var(--ui-touch); min-height: 44px; }
  label.choice { font: var(--ui-touch); min-height: 44px; }
}
`;

// Browser code shared by the three pages. Plain JavaScript in a string: the
// server's TypeScript has no DOM types. It uses the WebAuthn JSON helpers
// (Baseline 2025) and feature-detects the Signal API. What it shows is in the
// page's language: `write` and the texts are in ./page-script.ts.
const SCRIPT = `
const status = document.querySelector("[role=status]");
const say = (text) => { status.textContent = text; };
const post = (path, body, method = "POST") =>
  fetch(path, {
    method,
    // A problem comes back in the page's language.
    headers: {
      "Accept-Language": language,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const problemOf = async (response) => {
  const body = await response.json().catch(() => ({}));
  return body.error ?? ${written("answered", "{ status: String(response.status) }")};
};
const supported = () =>
  "PublicKeyCredential" in window &&
  typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function";
const cancelled = (error) => error.name === "NotAllowedError" || error.name === "AbortError";

/** Creates a passkey for options from the server; null if the person cancelled. */
const createPasskey = async (optionsJSON) => {
  const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(optionsJSON);
  try {
    return (await navigator.credentials.create({ publicKey })).toJSON();
  } catch (error) {
    if (cancelled(error)) return null;
    if (error.name === "InvalidStateError") {
      say(${written("hasPasskey")});
      return null;
    }
    throw error;
  }
};
const forget = async (rpId, credentialId) => {
  if (!PublicKeyCredential.signalUnknownCredential) return;
  await PublicKeyCredential.signalUnknownCredential({ rpId, credentialId }).catch(() => {});
};
const run = (button, action) => {
  button.addEventListener("click", async () => {
    button.disabled = true;
    say("");
    try {
      await action();
    } catch (error) {
      say(${written("failed", "{ reason: error.message }")});
    } finally {
      button.disabled = false;
    }
  });
};
for (const time of document.querySelectorAll("time[datetime]")) {
  time.textContent = new Date(time.dateTime).toLocaleString(
    language,
    "day" in time.dataset ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" },
  );
}

const page = document.body.dataset.page;
// Revoking a client needs no passkey, so it works in any browser.
for (const button of document.querySelectorAll("[data-revoke-grant]")) {
  run(button, async () => {
    const revoked = await post("/auth/grants/" + button.dataset.revokeGrant, undefined, "DELETE");
    if (!revoked.ok) return say(await problemOf(revoked));
    location.reload();
  });
}
${KEYS_SCRIPT}${GOOGLE_SCRIPT}if (!supported()) {
  for (const button of document.querySelectorAll("[data-passkey]")) button.disabled = true;
  say(${written("unsupported")});
} else if (page === "setup") {
  const code = location.hash.slice(1);
  const button = document.querySelector("#register");
  if (code === "") {
    button.disabled = true;
    say(${written("noSetupCode")});
  }
  run(button, async () => {
    const offer = await post("/auth/register/options", { code });
    if (!offer.ok) return say(await problemOf(offer));
    const { options } = await offer.json();
    const response = await createPasskey(options);
    if (response === null) return;
    const verified = await post("/auth/register/verify", { code, response });
    if (!verified.ok) {
      await forget(options.rp.id, response.id);
      return say(await problemOf(verified));
    }
    history.replaceState(null, "", location.pathname);
    location.assign(document.body.dataset.account);
  });
} else if (page === "login") {
  run(document.querySelector("#login"), async () => {
    const options = await (await post("/auth/login/options")).json();
    const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
    let response;
    try {
      response = (await navigator.credentials.get({ publicKey })).toJSON();
    } catch (error) {
      if (cancelled(error)) return;
      throw error;
    }
    const verified = await post("/auth/login/verify", { response });
    if (verified.status === 404) await forget(options.rpId, response.id);
    if (!verified.ok) return say(await problemOf(verified));
    location.assign(document.body.dataset.next);
  });
} else if (page === "account") {
  const { rpId, userId } = document.body.dataset;
  const ids = [...document.querySelectorAll("[data-passkey-id]")].map((li) => li.dataset.passkeyId);
  if (PublicKeyCredential.signalAllAcceptedCredentials) {
    PublicKeyCredential.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: ids,
    }).catch(() => {});
  }
  run(document.querySelector("#add"), async () => {
    const options = await (await post("/auth/passkeys/options")).json();
    const response = await createPasskey(options);
    if (response === null) return;
    const verified = await post("/auth/passkeys/verify", { response });
    if (!verified.ok) {
      await forget(rpId, response.id);
      return say(await problemOf(verified));
    }
    location.reload();
  });
  for (const button of document.querySelectorAll("[data-revoke]")) {
    run(button, async () => {
      const revoked = await post("/auth/passkeys/" + button.dataset.revoke, undefined, "DELETE");
      if (!revoked.ok) return say(await problemOf(revoked));
      // Here, not once reloaded: that may be the sign-in page, which has no list.
      await forget(rpId, button.dataset.revoke);
      location.reload();
    });
  }
  document.querySelector("#rename").addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = new FormData(event.target).get("name");
    const renamed = await post("/auth/account/name", { name });
    if (!renamed.ok) return say(await problemOf(renamed));
    const body = await renamed.json();
    if (PublicKeyCredential.signalCurrentUserDetails) {
      await PublicKeyCredential.signalCurrentUserDetails({
        rpId,
        userId,
        name: body.name,
        displayName: body.name,
      }).catch(() => {});
    }
    say(${written("accountRenamed", "{ name: body.name }")});
  });
  run(document.querySelector("#logout-others"), async () => {
    const ended = await post("/auth/logout/others");
    if (!ended.ok) return say(await problemOf(ended));
    say(${written("othersSignedOut")});
  });
  run(document.querySelector("#logout"), async () => {
    await post("/auth/logout");
    location.assign(document.body.dataset.login);
  });
}
`;

/** What a page may need beyond the shared look. */
export type PageOptions = {
  readonly status?: number;
  /** Headers to add, such as the OAuth consent helpers' cookie and anti-framing headers. */
  readonly headers?: Headers;
  /**
   * Origins a form on the page may send to, besides the server's own. A form
   * whose answer redirects elsewhere needs the target here too: browsers hold
   * the redirect to `form-action`.
   */
  readonly formTargets?: readonly string[];
  /** Whether the page runs the passkey script; only the passkey pages need it. */
  readonly script?: boolean;
  /**
   * Whether the title starts with Kushi. 1Password names a new passkey after
   * the page's title rather than `rp.name`, so the pages that register one put
   * Kushi first.
   */
  readonly kushiFirst?: boolean;
};

/** A page of the server's own, in the design system's look. */
export const page = (
  ui: Interface,
  title: string,
  bodyAttributes: Record<string, string>,
  content: string,
  options: PageOptions = {},
): Response => {
  const nonce = crypto.randomUUID();
  const attributes = Object.entries(bodyAttributes)
    .map(([name, value]) => ` data-${name}="${escape(value)}"`)
    .join("");
  const html = `<!doctype html>
<html lang="${ui.t.language()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${options.kushiFirst === true ? `Kushi – ${escape(title)}` : `${escape(title)} – Kushi`}</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body${attributes}>
<main>
${content}
<p role="status"></p>
</main>
${options.script === false ? "" : `<script type="module" nonce="${nonce}">${scriptTexts(ui)}${SCRIPT}</script>`}
</body>
</html>`;
  const headers = new Headers(options.headers);
  const own: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      `style-src 'nonce-${nonce}'`,
      "connect-src 'self'",
      "base-uri 'none'",
      ["form-action 'self'", ...(options.formTargets ?? [])].join(" "),
      "frame-ancestors 'none'",
    ].join("; "),
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
  };
  for (const [name, value] of Object.entries(own)) headers.set(name, value);
  return new Response(html, { status: options.status ?? 200, headers });
};

const setupPage = (ui: Interface): Response =>
  page(
    ui,
    ui.t(pagesMessages.setupTitle),
    { page: "setup", account: inLanguage("/account", ui.asked) },
    `<h1>${ui.html(pagesMessages.setupTitle)}</h1>
<p>${ui.html(pagesMessages.setupAbout)}</p>
<p class="muted">${ui.html(pagesMessages.setupDomain)}</p>
<button type="button" class="primary" id="register" data-passkey>${ui.html(pagesMessages.setupTitle)}</button>`,
    { kushiFirst: true },
  );

/**
 * Where to go after signing in: a path on this server, nothing else. Read the
 * way a browser reads an address, which drops tabs and line breaks and takes
 * `\` for `/`, and written out again, so the page gets what was checked. A
 * path may still start with `//` by then (`/.//other.example`), which names
 * another site once it stands alone.
 */
const nextPath = (url: URL): string => {
  const asked = url.searchParams.get("next") ?? "";
  const next = asked.startsWith("/") ? URL.parse(asked, url.origin) : null;
  return next === null || next.origin !== url.origin || next.pathname.startsWith("//")
    ? "/account"
    : `${next.pathname}${next.search}${next.hash}`;
};

const loginPage = (ui: Interface, url: URL): Response =>
  page(
    ui,
    ui.t(pagesMessages.loginTitle),
    { page: "login", next: inLanguage(nextPath(url), ui.asked) },
    `<h1>${ui.html(pagesMessages.loginHeading)}</h1>
<p>${ui.html(pagesMessages.loginAbout)}</p>
<button type="button" class="primary" id="login" data-passkey>${ui.html(pagesMessages.login)}</button>`,
  );

/** A moment, which the page's script writes in the reader's own time zone. */
const moment = (at: number): Html => ({
  html: `<time datetime="${new Date(at).toISOString()}"></time>`,
});

const passkeyItem = ({ html }: Interface, passkey: PasskeySummary, revocable: boolean): string => {
  const created = moment(passkey.createdAt);
  return `<li data-passkey-id="${escape(passkey.id)}">
<div>
<div class="passkey-name">${escape(passkey.algorithmName)}${
    passkey.weak
      ? ` <span class="weak" title="${html(pagesMessages.weakTitle)}">${html(pagesMessages.weak)}</span>`
      : ""
  }</div>
<div class="passkey-meta">${
    passkey.lastUsedAt === null
      ? html(pagesMessages.passkeyNotUsed, { created })
      : html(pagesMessages.passkeyUsed, { created, used: moment(passkey.lastUsedAt) })
  }</div>
</div>
<button type="button" class="danger" data-revoke="${escape(passkey.id)}"${
    revocable ? "" : ` disabled title="${html(pagesMessages.lastPasskey)}"`
  }>${html(pagesMessages.revoke)}</button>
</li>`;
};

const grantItem = ({ t, html }: Interface, grant: GrantView): string => {
  const canWrite = grant.scope.includes("write");
  const created = moment(grant.createdAt);
  const browser = grant.device === undefined ? undefined : browserIn(grant.device);
  const device = browser === undefined ? grant.device : t(pagesMessages.browserOn, browser);
  const access =
    device === undefined
      ? html(canWrite ? pagesMessages.grantWrite : pagesMessages.grantRead, { created })
      : html(canWrite ? pagesMessages.grantWriteOn : pagesMessages.grantReadOn, {
          created,
          device,
        });
  const used =
    grant.lastUsedAt === undefined
      ? html(pagesMessages.grantNotUsed)
      : html(pagesMessages.grantUsed, { used: moment(grant.lastUsedAt) });
  return `<li data-grant-id="${escape(grant.id)}">
<div>
<div class="grant-name">${escape(grant.clientName)}</div>
<div class="grant-meta">${access}</div>
<div class="grant-meta">${used}</div>
</div>
<button type="button" class="danger" data-revoke-grant="${escape(grant.id)}">${html(pagesMessages.revoke)}</button>
</li>`;
};

const grantsSection = (ui: Interface, grants: readonly GrantView[]): string =>
  `<h2>${ui.html(pagesMessages.grants)}</h2>
${
  grants.length === 0
    ? `<p class="muted">${ui.html(pagesMessages.noGrants)}</p>`
    : `<p class="muted">${ui.html(pagesMessages.grantsAbout)}</p>
<ul class="grants">
${grants.map((grant) => grantItem(ui, grant)).join("\n")}
</ul>`
}`;

const base64url = (text: string): string =>
  btoa(String.fromCodePoint(...new TextEncoder().encode(text)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

/**
 * What to do once the owner can sign in: make a vault in the app, and
 * bring an existing folder into it. Shown until the account has a vault.
 */
const firstVaultSection = ({ html }: Interface, origin: string): string =>
  `<h2>${html(pagesMessages.firstVault)}</h2>
<p>${html(pagesMessages.firstVaultApp, {
    app: (text) => ({ html: `<a href="/">${text.html}</a>` }),
    code: element("code"),
    origin,
  })}</p>
<p>${html(pagesMessages.firstVaultFolder)}</p>`;

const accountPage = (
  ui: Interface,
  account: AccountView,
  grants: readonly GrantView[],
  keys: readonly KeyView[],
  missing: ReadonlySet<string>,
  vaults: readonly VaultSummary[],
  google: string,
  rpId: string,
  origin: string,
): Response => {
  const firstVault = vaults.length === 0 ? firstVaultSection(ui, origin) : undefined;
  const only = account.passkeys.length === 1;
  const anyWeak = account.passkeys.some((passkey) => passkey.weak);
  const muted = (message: Message) => `<p class="muted">${ui.html(message)}</p>`;
  return page(
    ui,
    ui.t(pagesMessages.accountTitle),
    {
      page: "account",
      "rp-id": rpId,
      "user-id": base64url(account.id),
      login: inLanguage("/login", ui.asked),
    },
    `<h1>${ui.html(pagesMessages.accountTitle)}</h1>
${only ? `<p class="notice">${ui.html(pagesMessages.onlyPasskey)}</p>` : ""}
<form id="rename" class="inline">
<label>${ui.html(pagesMessages.accountName)}<input name="name" value="${escape(account.name)}" required maxlength="${MAX_NAME_LENGTH}" autocomplete="username"></label>
<button type="submit">${ui.html(pagesMessages.rename)}</button>
</form>
${muted(pagesMessages.renameAbout)}
<h2>${ui.html(pagesMessages.passkeys)}</h2>
<ul class="passkeys">
${account.passkeys.map((passkey) => passkeyItem(ui, passkey, !only)).join("\n")}
</ul>
${muted(pagesMessages.revokeAbout)}
${anyWeak ? muted(pagesMessages.weakAbout) : ""}
<button type="button" id="add" data-passkey>${ui.html(pagesMessages.addPasskey)}</button>
${firstVault ?? ""}
${grantsSection(ui, grants)}
${keysSection(ui, keys, vaults, missing, Date.now())}
${google}
<footer>
<h2>${ui.html(pagesMessages.signedInBrowsers)}</h2>
${muted(pagesMessages.signedInBrowsersAbout)}
<div class="actions">
<button type="button" id="logout-others">${ui.html(pagesMessages.logoutOthers)}</button>
<button type="button" id="logout">${ui.html(pagesMessages.logout)}</button>
</div>
</footer>`,
  );
};

/** Answers the request if it is one of the pages. */
export const authPage = async (
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
): Promise<Response | undefined> => {
  if (request.method !== "GET") return undefined;
  const url = new URL(request.url);
  switch (url.pathname) {
    case "/setup":
      return setupPage(await interfaceOf(request));
    case "/login":
      return loginPage(await interfaceOf(request), url);
    case "/account": {
      const ui = await interfaceOf(request);
      const account = await currentAccount(request, env);
      if (account === undefined) {
        return Response.redirect(`${url.origin}${inLanguage("/login", ui.asked)}`, 303);
      }
      const store = accounts(env);
      const vaults = await store.vaults(account.id);
      const keys = await store.integrationKeys(account.id);
      return accountPage(
        ui,
        await store.account(account.id),
        await accountGrants(env, oauth, account.id),
        keys,
        await keysMissingTargets(env, keys),
        vaults,
        googleSection(
          ui,
          await linkView(env, googleClient(env), account.id),
          url.searchParams.get("google"),
        ),
        url.hostname,
        url.origin,
      );
    }
    default:
      return undefined;
  }
};
