// The interface language (介面語言) of the server's pages: what the app that
// opens them asks for, else the browser's.
import { exports as worker } from "cloudflare:workers";
import { beforeAll, describe, expect, test } from "vitest";
import { createIntegrationKey } from "../access/testing.ts";
import { registerMcpClient } from "../mcp/testing.ts";
import {
  APP,
  authorize,
  authorizeUrl,
  browser,
  type Browser,
  createVault,
  grantDirectly,
  handleOf,
  ORIGIN,
  pkce,
  signedInOwner,
} from "../oauth/testing.ts";
import { softwarePasskey } from "./testing.ts";

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** What a page shows and says: without its styles, its script, and the texts of other pages in it. */
const shownIn = (html: string): string =>
  html
    .replaceAll(/<(style|script)\b[\s\S]*?<\/\1>/g, "")
    .replaceAll(/data-(?:next|login)="[^"]*"/g, "");

const languageOf = (html: string): string | undefined => /<html lang="([^"]*)">/.exec(html)?.[1];
const pageOf = async (user: Browser, path: string): Promise<string> =>
  (await user.get(path)).text();
const pathOf = (response: Response): string => {
  const { pathname, search } = new URL(response.headers.get("Location") ?? "", ORIGIN);
  return pathname + search;
};

const passkey = await softwarePasskey(-8);
let owner: Browser;

beforeAll(async () => {
  owner = await signedInOwner(passkey);
});

/** The owner's browser, now one that prefers `language`. */
const ownerIn = (language: string) => ({
  get: (path: string) => owner.send(path, { headers: { "Accept-Language": language } }),
});

describe("a page opened by itself", () => {
  test.each([
    ["ja", "ja", "パスキーでサインイン"],
    ["zh-CN,zh;q=0.9,en;q=0.8", "zh-Hant", "用 passkey 登入"],
    ["fr-FR,fr;q=0.9", "en", "Sign in with a passkey"],
    ["fr,ja;q=0.5,en;q=0.7", "en", "Sign in with a passkey"],
  ])("follows the browser that prefers %s", async (accepted, language, button) => {
    const html = await pageOf(browser(accepted), "/login");

    expect(languageOf(html)).toBe(language);
    expect(html).toContain(`>${button}</button>`);
  });

  test("is in English for a client that names no language", async () => {
    const answer = await worker.default.fetch(`${ORIGIN}/login`);

    expect(languageOf(await answer.text())).toBe("en");
  });

  test("puts Japanese fonts first in Japanese", async () => {
    expect(await pageOf(browser("ja"), "/login")).toMatch(
      /:root:lang\(ja\) \{\s*--font-sans:\s*"Kushi CJK Punct Sans", "Inter Variable", "Noto Sans JP Variable"/,
    );
  });
});

describe("from the app", () => {
  test("signing in is in the app's language all the way, whatever the browser prefers", async () => {
    const { challenge } = await pkce();
    const user = browser("en");
    const start = `${authorizeUrl(APP, { challenge })}&ui_locales=ja`;

    const toLogin = pathOf(await user.get(start));
    const login = await pageOf(user, toLogin);
    expect(languageOf(login)).toBe("ja");
    expect(login).toContain("Kushi にサインイン");
    const next = (/data-next="([^"]*)"/.exec(login)?.[1] ?? "").replaceAll("&amp;", "&");
    expect(next).toBe(start);

    const options = await (await user.postJson("/auth/login/options")).json();
    const response = await passkey.get(
      // oxlint-disable-next-line typescript/consistent-type-assertions, typescript/no-unsafe-type-assertion -- the server's own options
      options as Parameters<typeof passkey.get>[0],
      ORIGIN,
    );
    expect((await user.postJson("/auth/login/verify", { response })).status).toBe(200);
    const consent = await pageOf(user, next);
    expect(languageOf(consent)).toBe("ja");
    expect(consent).toContain("Kushi に保管庫の使用を許可しますか？");
    expect(consent).toContain("提供元：<strong>kushi.test</strong>。");

    // The form has no address of its own, so it goes to that of its page.
    expect(consent).toContain('<form method="post">');
    const answer = await user.postForm(next, [
      ["handle", handleOf(consent)],
      ["decision", "approve"],
      ["vaults", "chosen"],
    ]);
    expect(await answer.text()).toContain("保管庫が選択されていません");
  });

  test("the account page is in the app's language, and so is the sign-in it sends to", async () => {
    const signedOut = await browser("en").get("/account?vault=v&ui_locales=ja");
    const login = new URL(signedOut.headers.get("Location") ?? "");
    expect(login.pathname).toBe("/login");
    expect(login.searchParams.get("ui_locales")).toBe("ja");
    expect(login.searchParams.get("next")).toBe("/account?vault=v&ui_locales=ja");

    const account = await pageOf(owner, "/account?ui_locales=ja");
    expect(languageOf(account)).toBe("ja");
    // Where signing out goes.
    expect(account).toContain('data-login="/login?ui_locales=ja"');
    expect(await pageOf(browser("en"), "/setup?ui_locales=ja")).toContain(
      'data-account="/account?ui_locales=ja"',
    );
  });

  test("a browser keeps nothing of it: the next page opened by itself is in its own language", async () => {
    const user = browser("en");
    const asked = await user.get("/login?ui_locales=ja");

    expect(asked.headers.getSetCookie()).toEqual([]);
    expect(languageOf(await pageOf(user, "/login"))).toBe("en");
  });

  test.each(["tlh", "", "__proto__", 'ja"><script>alert(1)</script>', "../zh-Hant"])(
    "a language Kushi does not have (%s) gives way to the browser's, and is not in the page",
    async (value) => {
      const { challenge } = await pkce();
      const query = `ui_locales=${encodeURIComponent(value)}`;
      for (const path of [
        `/setup?${query}`,
        `/login?${query}`,
        `/login?${query}&next=${encodeURIComponent(`/account?${query}`)}`,
        pathOf(await browser().get(`${authorizeUrl(APP, { challenge })}&${query}`)),
        pathOf(await browser().get(`/account?${query}`)),
      ]) {
        const answer = await browser("ja").get(path);
        const html = await answer.text();

        expect(answer.status).toBe(200);
        expect(languageOf(html)).toBe("ja");
        expect(html).not.toContain("ui_locales");
        expect(html).not.toContain("alert(1)");
      }
    },
  );
});

test("an MCP client's sign-in, which says no language, follows the browser", async () => {
  const { challenge } = await pkce();
  const agent = await registerMcpClient();

  const html = await (await ownerIn("ja").get(authorizeUrl(agent, { challenge }))).text();

  expect(languageOf(html)).toBe("ja");
  expect(html).toContain("このアプリは自己登録されたもので");
  expect(html).toContain("このパソコン上のプログラム");
});

test("a problem the pages show comes in the language of the request", async () => {
  const answers = await Promise.all(
    ["ja", "en", "zh-TW"].map(async (language) => {
      const answer = await browser(language).postJson("/auth/register/options", { code: "no" });
      return (await answer.json<{ error: string }>()).error;
    }),
  );
  const name = await owner.send("/auth/account/name", {
    method: "POST",
    headers: { "Accept-Language": "en", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "" }),
  });

  expect(answers).toEqual([
    "このセットアップ用 URL は使用済みか、正しくありません。",
    "This setup address has already been used, or isn’t correct.",
    "這個設定網址已經用過，或不正確。",
  ]);
  expect(await name.json()).toEqual({ error: "An account name has 1 to 64 characters." });
});

test("the page's script asks for its answers in the page's language", async () => {
  const html = await pageOf(browser("ja"), "/login");

  expect(html).toContain('const language = "ja";');
  expect(html).toContain('"Accept-Language": language');
});

describe("every page, with something of everything on it", () => {
  const pages = async (language: string): Promise<readonly string[]> => {
    const user = ownerIn(language);
    const { challenge } = await pkce();
    const agent = await registerMcpClient();
    const answers = [
      await user.get("/setup"),
      await user.get("/login"),
      await user.get("/account"),
      await user.get(authorizeUrl(APP, { challenge })),
      await user.get(authorizeUrl(agent, { challenge })),
      await user.get(
        authorizeUrl({ ...APP, redirectUri: "https://elsewhere.test/" }, { challenge }),
      ),
      await owner.send("/authorize", {
        method: "POST",
        headers: { "Accept-Language": language },
        body: new URLSearchParams({ handle: "used" }),
      }),
      await owner.send("/authorize", {
        method: "POST",
        headers: { "Accept-Language": language },
        body: "no form",
      }),
    ];
    return Promise.all(answers.map((answer) => answer.text()));
  };

  beforeAll(async () => {
    const consent = { access: "write", vaults: "all" } as const;
    const { access_token } = await authorize(owner, consent);
    const vaults = [await createVault(access_token, "one"), await createVault(access_token, "two")];
    const account: { id: string } = await (await owner.get("/auth/account")).json();
    await grantDirectly(account.id, { ...consent, access: "read" }, APP, {
      clientName: "Kushi",
      device: "macOS 上的 Chrome",
    });
    const one = vaults.slice(0, 1);
    await createIntegrationKey(owner, {
      name: "k1",
      vaults,
      abilities: ["read", "append", "write"],
    });
    await createIntegrationKey(owner, { name: "k2", vaults: "all", abilities: ["append"] });
    await createIntegrationKey(owner, {
      name: "k3",
      vaults: one,
      reach: "folder",
      path: "gone",
      abilities: ["read"],
      expiresAt: Date.now() + 60_000,
    });
    await createIntegrationKey(owner, {
      name: "k4",
      vaults: one,
      reach: "file",
      path: "a.md",
      abilities: ["append"],
    });
  });

  test("has nothing of another language in English, its script included", async () => {
    for (const html of await pages("en")) {
      expect(languageOf(html)).toBe("en");
      expect(html.replaceAll(/<style\b[\s\S]*?<\/style>/g, "")).not.toMatch(HAN);
      expect(html).not.toMatch(KANA);
    }
  });

  test("is in Japanese in Japanese", async () => {
    const all = await pages("ja");
    for (const html of all) {
      expect(languageOf(html)).toBe("ja");
      expect(shownIn(html)).toMatch(KANA);
      // Characters and words that only Chinese has.
      expect(html).not.toMatch(/[這個檔筆記庫讀寫錄]{2}|目錄|[您嗎]/);
    }
    expect(all[2]).toContain("one、two · 保管庫全体 · 読み取り、追記、書き込み · 無期限");
    expect(all[2]).toContain("許可した端末：macOS の Chrome");
  });

  test("says in English what a key and an app may do", async () => {
    const [, , account = ""] = await pages("en");

    expect(account).toContain("one, two · Whole vault · Read, Append, Write · Never expires");
    expect(account).toContain("All vaults · Append only · Never expires");
    expect(account).toMatch(/Expires <time data-day datetime="[^"]+"><\/time>/);
    expect(account).toMatch(/Read-only · Authorized <time [^>]+><\/time> from Chrome on macOS/);
    expect(account).toContain("This folder is gone, so the key can’t reach any files.");
  });
});
