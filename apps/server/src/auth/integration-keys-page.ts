// The account page's integration keys (整合金鑰, ADR 0014): the list, the
// form that creates one and its script, and the form filled in from the
// page's address. ./pages.ts puts them into the account page.
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import type { Listing } from "@kushi/core/sync/protocol.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import type { Ability, Reach } from "../access/access.ts";
import { isExpired, type KeyView } from "../access/integration-keys.ts";
import type { Env } from "../env.ts";
import { MAX_NAME_LENGTH } from "./account-object.ts";
import { escape, type Html } from "./html.ts";
import { integrationKeysMessages } from "./integration-keys.messages.ts";
import type { Interface } from "./language.ts";
import { pageScriptMessages } from "./page-script.messages.ts";
import { written, writtenOfKeys } from "./page-script.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";

// The keys' part of the pages' script (./pages.ts), which defines `run`,
// `post`, `say`, `problemOf`, `write` and the texts before it. Revoking and renaming a key, and
// the form, need no passkey.
export const KEYS_SCRIPT = `// Integration keys need no passkey either.
for (const button of document.querySelectorAll("[data-revoke-key]")) {
  run(button, async () => {
    const revoked = await post("/auth/integration-keys/" + button.dataset.revokeKey, undefined, "DELETE");
    if (!revoked.ok) return say(await problemOf(revoked));
    location.reload();
  });
}
for (const button of document.querySelectorAll("[data-rename-key]")) {
  const item = button.closest("li");
  const form = item.querySelector("[data-rename-form]");
  const input = form.querySelector("[name=name]");
  const name = item.querySelector(".key-name");
  const close = () => {
    form.hidden = true;
    name.hidden = false;
    button.disabled = false;
    button.focus();
  };
  button.addEventListener("click", () => {
    form.hidden = false;
    name.hidden = true;
    button.disabled = true;
    input.select();
  });
  form.querySelector("[data-rename-cancel]").addEventListener("click", () => {
    form.reset();
    close();
  });
  form.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    form.reset();
    close();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    say("");
    const renamed = await post("/auth/integration-keys/" + button.dataset.renameKey, { name: input.value }, "PATCH");
    if (!renamed.ok) return say(await problemOf(renamed));
    const key = await renamed.json();
    name.textContent = key.name;
    input.defaultValue = key.name;
    close();
    say(${written("keyRenamed", "{ name: key.name }")});
  });
}
/** A day from a date input ("2026-12-31") as a local date. */
const localDay = (value) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const keyForm = document.querySelector("#create-key");
if (keyForm) {
  const expiresOn = keyForm.querySelector("[name=expires-on]");
  const today = new Date();
  expiresOn.min = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  for (const radio of keyForm.querySelectorAll("[name=expiry]")) {
    radio.addEventListener("change", () => {
      const onDay = keyForm.querySelector("[name=expiry]:checked").value === "day";
      expiresOn.disabled = !onDay;
      expiresOn.required = onDay;
      if (onDay) expiresOn.focus();
    });
  }
  const allVaults = keyForm.querySelector("[name=all-vaults]");
  const vaultBoxes = [...keyForm.querySelectorAll("[name=vault]")];
  const reaches = [...keyForm.querySelectorAll("[name=reach]")];
  const reachHint = keyForm.querySelector("#reach-hint");
  const pathField = keyForm.querySelector(".path-field");
  const pathInput = keyForm.querySelector("[name=path]");
  const pathHint = keyForm.querySelector("#path-hint");
  const suggestions = keyForm.querySelector("#key-paths");
  const reachOf = () => reaches.find((radio) => radio.checked)?.value ?? "vault";
  const ticked = () => vaultBoxes.filter((box) => box.checked);
  // A vault's folders and files, fetched once, for the path's suggestions.
  const listings = new Map();
  const entriesOf = (vault) => {
    if (!listings.has(vault)) {
      listings.set(
        vault,
        fetch("/auth/vaults/" + encodeURIComponent(vault) + "/paths")
          .then((response) => (response.ok ? response.json() : { entries: [] }))
          .then((body) => body.entries),
      );
    }
    return listings.get(vault);
  };
  const suggest = async () => {
    const reach = reachOf();
    const [vault] = ticked();
    if (reach === "vault" || vault === undefined) return;
    const kind = reach === "folder" ? "folder" : "file";
    const entries = (await entriesOf(vault.value)).filter((entry) => entry.kind === kind);
    if (reachOf() !== reach || ticked()[0] !== vault) return;
    suggestions.replaceChildren(
      ...entries.map((entry) => Object.assign(document.createElement("option"), { value: entry.path })),
    );
  };
  // Narrowing to a folder or a file needs exactly one vault.
  const update = () => {
    for (const box of vaultBoxes) box.disabled = allVaults.checked;
    const count = allVaults.checked ? Infinity : ticked().length;
    const narrow = count === 1;
    for (const radio of reaches) radio.disabled = radio.value !== "vault" && !narrow;
    if (!narrow) reaches[0].checked = true;
    reachHint.textContent = allVaults.checked
      ? ${written("reachAll")}
      : count > 1
        ? ${written("reachMany", "{ count }")}
        : ${written("reachOne")};
    const reach = reachOf();
    pathField.hidden = reach === "vault";
    pathInput.required = reach !== "vault";
    pathInput.setAttribute("aria-label", reach === "folder" ? ${written("folderPath")} : ${written("filePath")});
    pathInput.placeholder = reach === "folder" ? ${written("folderExample")} : ${written("fileExample")};
    pathHint.textContent =
      reach === "folder"
        ? ${written("folderHint")}
        : ${written("fileHint")};
    void suggest();
  };
  keyForm.addEventListener("change", update);
  update();
  keyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    say("");
    const form = new FormData(keyForm);
    const all = form.get("all-vaults") !== null;
    const vaults = all ? "all" : form.getAll("vault");
    const abilities = form.getAll("ability");
    const reach = reachOf();
    const path = String(form.get("path") ?? "").trim();
    if (vaults.length === 0) return say(${written("noVault")});
    if (abilities.length === 0) return say(${written("noAbility")});
    // A key works through the whole of the day picked: until the next one starts here.
    const day = form.get("expiry") === "day" ? localDay(form.get("expires-on")) : null;
    const expiresAt =
      day === null ? null : new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    const created = await post("/auth/integration-keys", {
      name: form.get("name"),
      vaults,
      abilities,
      expiresAt,
      reach,
      ...(reach === "vault" ? {} : { path }),
    });
    if (!created.ok) return say(await problemOf(created));
    const key = await created.json();
    const names = ticked().map((box) => box.dataset.name).join(${writtenOfKeys("separator")});
    const where = all
      ? ${writtenOfKeys("allVaults")}
      : reach === "vault"
        ? ${writtenOfKeys("wholeVaults", "{ vaults: names }")}
        : names + " › " + path + (reach === "folder" ? "/" : "");
    const can =
      abilities.length === 1 && abilities[0] === "append"
        ? ${writtenOfKeys("appendOnly")}
        : abilities.map((ability) => keyTexts[ability]).join(${writtenOfKeys("separator")});
    const shown = document.querySelector("#key-created");
    shown.querySelector("[data-key-name]").textContent = ${written("keyCreated", "{ name: key.name }")};
    shown.querySelector("[data-key]").textContent = key.key;
    const expiry =
      day === null
        ? ${writtenOfKeys("never")}
        : ${writtenOfKeys("expires", '{ day: day.toLocaleDateString(language, { dateStyle: "medium" }) }')};
    shown.querySelector("[data-key-summary]").textContent = where + " · " + can + " · " + expiry;
    keyForm.hidden = true;
    shown.hidden = false;
    shown.querySelector("[data-copy-key]").focus();
  });
  const shown = document.querySelector("#key-created");
  run(shown.querySelector("[data-copy-key]"), async () => {
    await navigator.clipboard.writeText(shown.querySelector("[data-key]").textContent);
    say(${written("keyCopied")});
  });
  shown.querySelector("[data-key-saved]").addEventListener("click", () => location.reload());
}
`;

const ABILITY_NAMES: Record<Ability, Message> = {
  read: integrationKeysMessages.read,
  append: integrationKeysMessages.append,
  write: integrationKeysMessages.write,
};

/** Where a key reaches, in words: the vaults' names, or all of them. */
const reachText = (
  { t, html }: Interface,
  reach: Reach,
  vaults: readonly VaultSummary[],
): string => {
  const nameOf = (id: string): string =>
    vaults.find((vault) => vault.id === id)?.name ?? t(integrationKeysMessages.deletedVault);
  switch (reach._tag) {
    case "Vaults":
      return reach.vaults === "all"
        ? html(integrationKeysMessages.allVaults)
        : html(integrationKeysMessages.wholeVaults, {
            vaults: reach.vaults.map(nameOf).join(t(integrationKeysMessages.separator)),
          });
    case "Folder":
      return `${escape(nameOf(reach.vault))} › <code>${escape(reach.path)}/</code>`;
    case "File":
      return `${escape(nameOf(reach.vault))} › <code>${escape(reach.path)}</code>`;
    default:
      return unreachable(reach);
  }
};

/**
 * The last day a key works, for the page's script to write in the owner's
 * time zone. A key expires at the end of the day picked, so the day is the
 * one just before that moment.
 */
const lastDay = (expiresAt: number): Html => ({
  html: `<time data-day datetime="${new Date(expiresAt - 1).toISOString()}"></time>`,
});

/** What a key may do, in words; "Append only" for the relay's kind of key. */
const abilitiesText = ({ t, html }: Interface, abilities: readonly Ability[]): string =>
  abilities.length === 1 && abilities[0] === "append"
    ? html(integrationKeysMessages.appendOnly)
    : escape(
        abilities
          .map((ability) => t(ABILITY_NAMES[ability]))
          .join(t(integrationKeysMessages.separator)),
      );

/**
 * Why a key whose folder or file is not in its vault reaches nothing, or
 * not yet: a file it may append to or write is made the first time.
 */
const missingText = ({ html }: Interface, key: KeyView): string | undefined => {
  switch (key.reach._tag) {
    case "Vaults":
      return undefined;
    case "Folder":
      return `<div class="key-meta warn">${html(integrationKeysMessages.folderGone)}</div>`;
    case "File":
      return key.abilities.some((ability) => ability !== "read")
        ? `<div class="key-meta">${html(integrationKeysMessages.fileNotYet)}</div>`
        : `<div class="key-meta warn">${html(integrationKeysMessages.fileGone)}</div>`;
    default:
      return unreachable(key.reach);
  }
};

const keyItem = (
  ui: Interface,
  key: KeyView,
  vaults: readonly VaultSummary[],
  missing: boolean,
  now: number,
): string => {
  const { html } = ui;
  const time = (at: number): Html => ({
    html: `<time datetime="${new Date(at).toISOString()}"></time>`,
  });
  const created = time(key.createdAt);
  const used =
    key.lastUsedAt === null
      ? html(integrationKeysMessages.notUsed, { created })
      : html(integrationKeysMessages.used, { created, used: time(key.lastUsedAt) });
  const expired = isExpired(key, now);
  const expiry =
    key.expiresAt === null
      ? html(integrationKeysMessages.never)
      : html(integrationKeysMessages.expires, { day: lastDay(key.expiresAt) });
  return `<li data-key-id="${escape(key.id)}">
<div>
<div class="key-name">${escape(key.name)}</div>
<form class="inline key-rename" data-rename-form hidden>
<input name="name" value="${escape(key.name)}" required maxlength="${MAX_NAME_LENGTH}" aria-label="${html(integrationKeysMessages.newName)}">
<button type="submit" class="primary">${html(integrationKeysMessages.save)}</button>
<button type="button" data-rename-cancel>${html(integrationKeysMessages.cancel)}</button>
</form>
<div class="key-meta">${reachText(ui, key.reach, vaults)} · ${abilitiesText(ui, key.abilities)}${expired ? "" : ` · ${expiry}`}</div>
<div class="key-meta">${used}</div>
${expired && key.expiresAt !== null ? `<div class="key-meta warn">${html(integrationKeysMessages.expired, { day: lastDay(key.expiresAt) })}</div>` : ""}
${missing ? (missingText(ui, key) ?? "") : ""}
</div>
<div class="key-actions">
<button type="button" data-rename-key="${escape(key.id)}">${html(integrationKeysMessages.rename)}</button>
<button type="button" class="danger" data-revoke-key="${escape(key.id)}">${html(integrationKeysMessages.revoke)}</button>
</div>
</li>`;
};

/**
 * The keys whose folder or file is not in their vault, by ID: they reach
 * nothing, or a file not made yet.
 */
export const keysMissingTargets = async (
  env: Env,
  keys: readonly KeyView[],
): Promise<ReadonlySet<string>> => {
  const listings = new Map<string, Promise<Listing>>();
  const listing = (vault: string): Promise<Listing> => {
    const known = listings.get(vault);
    if (known !== undefined) return known;
    const listed = env.VAULT.get(env.VAULT.idFromName(vault)).list();
    listings.set(vault, listed);
    return listed;
  };
  const missing = new Set<string>();
  for (const key of keys) {
    const reach = key.reach;
    if (reach._tag === "Vaults") continue;
    const kind = reach._tag === "Folder" ? "folder" : "file";
    const { entries } = await listing(reach.vault);
    if (!entries.some((entry) => entry.path === reach.path && entry.kind === kind)) {
      missing.add(key.id);
    }
  }
  return missing;
};

/**
 * Integration keys (整合金鑰): the list, the form that creates one, and the
 * panel that shows a new key once, which the page's script fills in.
 */
export const keysSection = (
  ui: Interface,
  keys: readonly KeyView[],
  vaults: readonly VaultSummary[],
  missing: ReadonlySet<string>,
  now: number,
): string => {
  const { html } = ui;
  return `<h2>${html(integrationKeysMessages.title)}</h2>
<p class="muted">${html(integrationKeysMessages.about)}</p>
${
  keys.length === 0
    ? ""
    : `<ul class="keys">
${keys.map((key) => keyItem(ui, key, vaults, missing.has(key.id), now)).join("\n")}
</ul>`
}
<form id="create-key" class="card">
<div class="card-title">${html(integrationKeysMessages.createTitle)}</div>
<label>${html(integrationKeysMessages.name)}<input name="name" required maxlength="${MAX_NAME_LENGTH}" placeholder="${html(integrationKeysMessages.nameExample)}"></label>
<fieldset>
<legend>${html(integrationKeysMessages.vaults)}</legend>
${vaults
  .map(
    (vault) =>
      `<label class="choice"><input type="checkbox" name="vault" value="${escape(vault.id)}" data-name="${escape(vault.name)}">${escape(vault.name)}</label>`,
  )
  .join("\n")}
<label class="choice"><input type="checkbox" name="all-vaults">${html(integrationKeysMessages.everyVault)}</label>
</fieldset>
<fieldset aria-describedby="reach-hint">
<legend>${html(integrationKeysMessages.reach)}</legend>
<label class="choice"><input type="radio" name="reach" value="vault" checked>${html(integrationKeysMessages.reachVault)}</label>
<label class="choice"><input type="radio" name="reach" value="folder">${html(integrationKeysMessages.reachFolder)}</label>
<label class="choice"><input type="radio" name="reach" value="file">${html(integrationKeysMessages.reachFile)}</label>
<div class="path-field" hidden>
<input name="path" list="key-paths" autocomplete="off" spellcheck="false" aria-describedby="path-hint">
<datalist id="key-paths"></datalist>
<p class="hint" id="path-hint"></p>
</div>
<p class="hint" id="reach-hint">${html(pageScriptMessages.reachOne)}</p>
</fieldset>
<fieldset>
<legend>${html(integrationKeysMessages.abilities)}</legend>
<label class="choice"><input type="checkbox" name="ability" value="read">${html(integrationKeysMessages.abilityRead)}</label>
<label class="choice"><input type="checkbox" name="ability" value="append">${html(integrationKeysMessages.abilityAppend)}</label>
<label class="choice"><input type="checkbox" name="ability" value="write">${html(integrationKeysMessages.abilityWrite)}</label>
</fieldset>
<fieldset>
<legend>${html(integrationKeysMessages.expiry)}</legend>
<label class="choice"><input type="radio" name="expiry" value="never" checked>${html(integrationKeysMessages.expiryNever)}</label>
<label class="choice"><input type="radio" name="expiry" value="day">${html(integrationKeysMessages.expiryDay)}</label>
<div class="nested"><input type="date" name="expires-on" aria-label="${html(integrationKeysMessages.lastDay)}" disabled></div>
</fieldset>
<div class="actions"><button type="submit" class="primary">${html(integrationKeysMessages.create)}</button></div>
</form>
<div id="key-created" class="notice" hidden>
<p class="card-title" data-key-name></p>
<p>${html(integrationKeysMessages.shownOnce)}</p>
<div class="key-shown"><code data-key></code><button type="button" class="primary" data-copy-key>${html(integrationKeysMessages.copy)}</button></div>
<p class="muted" data-key-summary></p>
<p class="muted">${html(integrationKeysMessages.usage, {
    header: { html: "<code>Authorization: Bearer kushi_ik_…</code>" },
  })}</p>
<button type="button" data-key-saved>${html(integrationKeysMessages.saved)}</button>
</div>`;
};

/**
 * The account page with the form for a new integration key filled in from
 * its address, `?vault=…&reach=file|folder&path=…`, as the app's file tree
 * opens it (為這個檔案建立整合金鑰…): the vault ticked, the reach and path
 * set, and focus, so the page too, on the key's name, the one thing left.
 * The page's script then shows the path field as for any reach. A vault
 * that is not the account's fills in nothing.
 */
export const prefillKeyForm = (
  response: Response,
  url: URL,
  vaults: readonly VaultSummary[],
): Response => {
  const vault = url.searchParams.get("vault");
  if (vault === null || !vaults.some((each) => each.id === vault)) return response;
  const reach = url.searchParams.get("reach");
  const path = url.searchParams.get("path") ?? "";
  const narrowed = (reach === "file" || reach === "folder") && path !== "";
  const rewriter = new HTMLRewriter()
    .on('#create-key input[name="name"]', {
      element: (input) => {
        input.setAttribute("autofocus", "");
      },
    })
    .on('#create-key input[name="vault"]', {
      element: (input) => {
        if (input.getAttribute("value") === vault) input.setAttribute("checked", "");
      },
    });
  if (!narrowed) return rewriter.transform(response);
  return rewriter
    .on('#create-key input[name="reach"]', {
      element: (input) => {
        if (input.getAttribute("value") === reach) input.setAttribute("checked", "");
        else input.removeAttribute("checked");
      },
    })
    .on('#create-key input[name="path"]', {
      element: (input) => {
        // The rewriter escapes only the quote: an `&` would read as a character reference.
        input.setAttribute("value", escape(path));
      },
    })
    .transform(response);
};
