// The OAuth consent page at /authorize: a signed-in user lets a client
// (the Kushi app, an MCP client) reach some or all of their vaults,
// read-only or read-write. The OAuth provider's consent helpers bind the form
// to this browser, use it once, and forbid framing.
import { googleClient } from "../google/api.ts";
import { isAppClient } from "./clients.ts";
import {
  AuthorizationError,
  CimdFetchError,
  type AuthRequest,
  type ConsentDescription,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { fromPromise, panic, type Result } from "@kushi/core/lib/result/index.ts";
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import type { Env } from "../env.ts";
import { element, escape } from "../auth/html.ts";
import { inLanguage, type Interface, interfaceOf } from "../auth/language.ts";
import { page } from "../auth/pages.ts";
import { accounts, currentAccount } from "../auth/session.ts";
import { consentMessages } from "./consent.messages.ts";
import type { GrantProps, Scope } from "./grant.ts";
import { deviceOf, type GrantMetadata } from "./grants.ts";

/** The provider's own errors are expected; anything else is a defect or an outage. */
const expected = (cause: unknown): AuthorizationError | CimdFetchError =>
  cause instanceof AuthorizationError || cause instanceof CimdFetchError
    ? cause
    : panic("The OAuth provider failed unexpectedly.", cause);

const attempt = async <T>(
  call: () => Promise<T>,
): Promise<Result<T, AuthorizationError | CimdFetchError>> => fromPromise(call, expected);

const problemPage = (ui: Interface, title: Message, message: string): Response =>
  page(
    ui,
    ui.t(title),
    { page: "consent-error" },
    `<h1>${ui.html(title)}</h1>
<p>${escape(message)}</p>`,
    { status: 400, script: false },
  );

/** What a failed authorization request shows: back to the client when that is safe, else here. */
const failure = (ui: Interface, error: AuthorizationError | CimdFetchError): Response => {
  if (error instanceof AuthorizationError && error.redirectTo !== undefined) {
    return Response.redirect(error.redirectTo, 302);
  }
  if (error instanceof AuthorizationError) {
    return problemPage(
      ui,
      consentMessages.failedTitle,
      ui.t(consentMessages.invalidRequest, { reason: error.description }),
    );
  }
  // The page cannot say why, as the document's host is not the user's to fix;
  // the OAuth provider has printed the reason to the Worker's log.
  return problemPage(ui, consentMessages.failedTitle, ui.t(consentMessages.unknownClient));
};

const vaultChoices = (ui: Interface, vaults: readonly VaultSummary[]): string =>
  vaults.length === 0
    ? ""
    : `<label class="choice"><input type="radio" name="vaults" value="chosen"> ${ui.html(consentMessages.chosenVaults)}</label>
${vaults
  .map(
    (vault) =>
      `<label class="choice nested"><input type="checkbox" name="vault" value="${escape(vault.id)}"> ${escape(vault.name)}</label>`,
  )
  .join("\n")}`;

const consentPage = (
  ui: Interface,
  details: ConsentDescription,
  handle: string,
  vaults: readonly VaultSummary[],
  readsEvents: boolean,
  headers: Headers,
): Response => {
  const { html, t } = ui;
  const client = details.clientName;
  const domain = details.clientDomain;
  const host = details.redirectHost;
  const strong = element("strong");
  const origin =
    domain === undefined
      ? html(consentMessages.fromNowhere, { host, strong })
      : html(consentMessages.from, { domain, host, strong });
  // A client that asks only for `read` gets read-only by default.
  const wantsWrite = details.scope.length === 0 || details.scope.includes("write");
  return page(
    ui,
    t(consentMessages.title, { client }),
    { page: "consent" },
    `<h1>${html(consentMessages.heading, { client })}</h1>
<p>${origin}</p>
${details.redirectIsLoopback ? `<p class="notice">${html(consentMessages.loopback)}</p>` : ""}
${readsEvents ? `<p>${html(consentMessages.calendar)}</p>` : ""}
<form method="post">
<input type="hidden" name="handle" value="${escape(handle)}">
<fieldset>
<legend>${html(consentMessages.vaults)}</legend>
<label class="choice"><input type="radio" name="vaults" value="all" checked> ${html(consentMessages.allVaults)}</label>
${vaultChoices(ui, vaults)}
</fieldset>
<fieldset>
<legend>${html(consentMessages.access)}</legend>
<label class="choice"><input type="radio" name="access" value="write"${wantsWrite ? " checked" : ""}> ${html(consentMessages.write)}</label>
<label class="choice"><input type="radio" name="access" value="read"${wantsWrite ? "" : " checked"}> ${html(consentMessages.read)}</label>
</fieldset>
<div class="actions">
<button type="submit" class="primary" name="decision" value="approve">${html(consentMessages.allow)}</button>
<button type="submit" name="decision" value="deny">${html(consentMessages.deny)}</button>
</div>
</form>`,
    {
      headers,
      script: false,
      // Approving or declining redirects to the client.
      formTargets: [new URL(details.redirectUri).origin],
    },
  );
};

/** The /login URL that comes back to this request once signed in. */
const signInFirst = (url: URL, asked: Interface["asked"]): Response =>
  Response.redirect(
    `${url.origin}${inLanguage(`/login?next=${encodeURIComponent(`${url.pathname}${url.search}`)}`, asked)}`,
    303,
  );

const showConsent = async (request: Request, env: Env, oauth: OAuthHelpers): Promise<Response> => {
  const ui = await interfaceOf(request);
  const parsed = await attempt(() => oauth.parseAuthRequest(request));
  if (parsed._tag === "Err") return failure(ui, parsed.error);
  const account = await currentAccount(request, env);
  if (account === undefined) return signInFirst(new URL(request.url), ui.asked);
  // Described first: a lookup that fails leaves nothing behind in KV.
  const details = await attempt(() => oauth.describeConsent(parsed.value));
  if (details._tag === "Err") return failure(ui, details.error);
  const consent = await oauth.beginConsent(parsed.value);
  const vaults = await accounts(env).vaults(account.id);
  // Said only where there is something to see (`mayReadEvents`).
  const readsEvents = googleClient(env) !== undefined && isAppClient(parsed.value.clientId);
  return consentPage(ui, details.value, consent.handle, vaults, readsEvents, consent.headers);
};

const expired = (ui: Interface): Response =>
  problemPage(ui, consentMessages.expiredTitle, ui.t(consentMessages.expired));

/** What the user chose, or undefined when the form does not make sense. */
const choice = (
  form: FormData,
  owned: readonly VaultSummary[],
): { scope: Scope[]; props: GrantProps } | undefined => {
  const scope: Scope[] = form.get("access") === "write" ? ["read", "write"] : ["read"];
  if (form.get("vaults") === "all") return { scope, props: { vaults: "all" } };
  const chosen = form.getAll("vault").filter((id) => typeof id === "string");
  if (chosen.length === 0) return undefined;
  if (!chosen.every((id) => owned.some((vault) => vault.id === id))) return undefined;
  return { scope, props: { vaults: chosen } };
};

const answerConsent = async (
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
): Promise<Response> => {
  // The form is sent to the address of the page it is on, language included.
  const ui = await interfaceOf(request);
  const account = await currentAccount(request, env);
  if (account === undefined) return expired(ui);
  const read = await fromPromise(
    () => request.formData(),
    () => undefined,
  );
  if (read._tag === "Err") {
    return problemPage(ui, consentMessages.unreadableTitle, ui.t(consentMessages.unreadable));
  }
  const form = read.value;
  const handle = form.get("handle");
  if (typeof handle !== "string") return expired(ui);

  if (form.get("decision") !== "approve") {
    const denied = await attempt(() => oauth.denyConsent(request, handle));
    if (denied._tag === "Err") return expired(ui);
    denied.value.headers.set("Location", denied.value.redirectTo);
    return new Response(null, { status: 302, headers: denied.value.headers });
  }

  const chosen = choice(form, await accounts(env).vaults(account.id));
  if (chosen === undefined) {
    return problemPage(ui, consentMessages.noVaultTitle, ui.t(consentMessages.noVault));
  }
  const approved = await attempt(() =>
    oauth.approveConsent(request, handle, { scope: chosen.scope }),
  );
  if (approved._tag === "Err") return expired(ui);
  const described = await attempt(() => oauth.describeConsent(approved.value.request));
  const device = deviceOf(request.headers.get("User-Agent"));
  const metadata: GrantMetadata = {
    clientName:
      described._tag === "Ok" ? described.value.clientName : approved.value.request.clientId,
    ...(device === undefined ? {} : { device }),
  };
  const completed = await attempt(() =>
    oauth.completeAuthorization({
      request: approved.value.request satisfies AuthRequest,
      userId: account.id,
      metadata,
      scope: approved.value.request.scope,
      props: { ...chosen.props, clientName: metadata.clientName } satisfies GrantProps,
    }),
  );
  if (completed._tag === "Err") return expired(ui);
  approved.value.headers.set("Location", completed.value.redirectTo);
  return new Response(null, { status: 302, headers: approved.value.headers });
};

/** Answers /authorize: shows the consent page, or takes its answer. */
export const authorizePage = async (
  request: Request,
  env: Env,
  oauth: OAuthHelpers,
): Promise<Response | undefined> => {
  if (new URL(request.url).pathname !== "/authorize") return undefined;
  if (request.method === "GET") return showConsent(request, env, oauth);
  if (request.method === "POST") return answerConsent(request, env, oauth);
  return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
};
