// The account page's section for Google Calendar (行程, ADR 0026) and its
// script. ../auth/pages.ts puts them into the page.
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { element, escape, type Html } from "../auth/html.ts";
import { inLanguage, type Interface } from "../auth/language.ts";
import { googleMessages } from "./google.messages.ts";
import type { LinkView } from "./linking.ts";

/** Where the section is on the account page. */
export const GOOGLE_SECTION = "google-calendar";

const COMMAND = "scripts/deploy-kushi.sh google-calendar";

// `run`, `post`, `say` and `problemOf` are in ../auth/pages.ts, before it.
export const GOOGLE_SCRIPT = `// Neither does Google Calendar.
if (new URLSearchParams(location.search).has("google")) {
  // What went on is said once: not again when the page is reloaded.
  const address = new URL(location.href);
  address.searchParams.delete("google");
  history.replaceState(null, "", address);
}
for (const button of document.querySelectorAll("[data-google-connect]")) {
  run(button, async () => {
    const begun = await post(button.dataset.googleConnect);
    if (!begun.ok) return say(await problemOf(begun));
    location.assign((await begun.json()).url);
  });
}
for (const button of document.querySelectorAll("[data-google-disconnect]")) {
  run(button, async () => {
    const gone = await post("/auth/google", undefined, "DELETE");
    if (!gone.ok) return say(await problemOf(gone));
    if ((await gone.json()).revoked) return location.reload();
    const address = new URL(location.href);
    address.searchParams.set("google", "disconnected-here");
    address.hash = "";
    location.replace(address);
  });
}
for (const box of document.querySelectorAll("[name=calendar]")) {
  box.addEventListener("change", async () => {
    say("");
    box.disabled = true;
    const shown = box.checked;
    const kept = await post("/auth/google/calendars", { calendar: box.value, shown }).catch(() => null);
    box.disabled = false;
    if (kept?.ok) return;
    box.checked = !shown;
    say(kept === null ? texts.offline : await problemOf(kept));
  });
}
`;

/** What the account page says once, by the word in its address. */
const noticeText = ({ html }: Interface, notice: string): string | undefined => {
  switch (notice) {
    case "expired":
    case "cancelled":
    case "scopes":
    case "api":
    case "failed":
      return html(googleMessages[notice]);
    case "client":
      return html(googleMessages.client, { command: element("code")({ html: COMMAND }) });
    case "disconnected-here":
      return html(googleMessages.disconnectedHere, {
        page: (text) => ({
          html: `<a href="https://myaccount.google.com/connections" target="_blank" rel="noopener">${text.html}</a>`,
        }),
      });
    default:
      return undefined;
  }
};

const moment = (at: number): Html => ({
  html: `<time datetime="${new Date(at).toISOString()}"></time>`,
});

const accountRow = ({ html }: Interface, googleAccount: string, meta: string, warn: boolean) =>
  `<ul class="grants"><li>
<div>
<div class="grant-name">${escape(googleAccount)}</div>
<div class="grant-meta${warn ? " warn" : ""}">${meta}</div>
</div>
<button type="button" class="danger" data-google-disconnect>${html(googleMessages.disconnect)}</button>
</li></ul>`;

const connectButton = (ui: Interface, message: "connect" | "reconnect"): string =>
  `<button type="button" class="primary" data-google-connect="${escape(inLanguage("/auth/google/connect", ui.asked))}">${ui.html(googleMessages[message])}</button>`;

const content = (ui: Interface, view: LinkView): string => {
  const { html } = ui;
  const muted = (text: string) => `<p class="muted">${text}</p>`;
  switch (view._tag) {
    case "Unset":
      return `<p>${html(googleMessages.unset)}</p>
<pre><code>${COMMAND}</code></pre>
${muted(html(googleMessages.unsetAbout))}
${view.googleAccount === undefined ? "" : accountRow(ui, view.googleAccount, "", false)}`;
    case "Unlinked":
      return `<p>${html(googleMessages.about)}</p>
<p>${connectButton(ui, "connect")}</p>
${muted(html(googleMessages.connectAbout))}`;
    case "Ended":
      return `<p class="notice">${html(googleMessages.ended)}</p>
${accountRow(
  ui,
  view.googleAccount,
  view.lastReadAt === null
    ? html(googleMessages.neverRead)
    : html(googleMessages.lastRead, { read: moment(view.lastReadAt) }),
  true,
)}
<p>${connectButton(ui, "reconnect")}</p>`;
    case "Linked": {
      const { calendars } = view;
      return `${muted(html(googleMessages.connectedAbout))}
${accountRow(ui, view.googleAccount, html(googleMessages.connected, { connected: moment(view.linkedAt) }), false)}
${
  typeof calendars === "string"
    ? `<p class="notice">${html(googleMessages[calendars])}</p>`
    : `<fieldset>
<legend>${html(googleMessages.calendars)}</legend>
${calendars
  .map(
    // The page's policy allows no style attribute, so the colour is an SVG's.
    ({ id, name, color, shown }) =>
      `<label class="choice"><input type="checkbox" name="calendar" value="${escape(id)}" autocomplete="off"${shown ? " checked" : ""}><svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="3" fill="${escape(color)}"/></svg><span>${escape(name)}</span></label>`,
  )
  .join("\n")}
</fieldset>`
}`;
    }
    default:
      return unreachable(view);
  }
};

/** The section, with what `notice` stands for above it. */
export const googleSection = (ui: Interface, view: LinkView, notice: string | null): string => {
  const said = noticeText(ui, notice ?? "");
  return `<h2 id="${GOOGLE_SECTION}">${ui.html(googleMessages.title)}</h2>
${said === undefined ? "" : `<p class="notice">${said}</p>`}
${content(ui, view)}`;
};
