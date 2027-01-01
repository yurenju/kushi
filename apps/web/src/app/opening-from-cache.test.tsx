// Opening a vault this device opened before (#554): what it kept shows at
// once, while the server is asked in the background; and what that finds out
// is told over the vault, which stays open.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attachmentDatabaseOf } from "../adapters/attachment-cache.ts";
import { fakeKushiServer, type FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { type SettingStore, withKushiServer } from "../adapters/kushi-server-source.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  loggingFetch,
  renderApp,
  showFileTreeIn,
  signInProgress,
  syncState,
  unmountApps,
} from "./testing.tsx";
import { serverCaches } from "../adapters/local-cache.ts";
import { copyMark } from "./vault/file-names.ts";

const APP_ORIGIN = "https://app.kushi.test";
const HOUR = 60 * 60 * 1000;
/** How long a poll waits for a note to open: that reads IndexedDB, slow on a busy machine. */
const OPENED = { timeout: 10_000 };

/** The IndexedDB databases the tests made, deleted after each test. */
const databases: string[] = [];

beforeEach(() => showFileTreeIn("日記本"));

/** The servers the tests made. */
const servers: FakeKushiServer[] = [];

afterEach(async () => {
  unmountApps();
  // A token being renewed holds a Web Lock, which the next test's device waits for too.
  for (const server of servers.splice(0)) server.answerAgain();
  await Promise.all(
    databases.splice(0).map(
      (name) =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase(name).onsuccess = resolve;
        }),
    ),
  );
});

/** One device: its settings, and its local cache in an IndexedDB database of its own. */
type Device = { readonly settings: SettingStore; readonly cache: string };

const newDevice = (): Device => {
  const stored = new Map<string, string>();
  const cache = `kushi-cache-test-${crypto.randomUUID()}`;
  databases.push(cache, attachmentDatabaseOf(cache));
  return {
    cache,
    settings: {
      read: (key) => stored.get(key),
      write: (key, value) => {
        if (value === undefined) stored.delete(key);
        else stored.set(key, value);
      },
    },
  };
};

/** What the browser was sent to, and asked for, during a visit. */
type Seen = { readonly redirects: string[]; readonly requests: string[] };

/** Opens the app on `device` at `path`, `later` ms from now. */
const open = async (
  server: FakeKushiServer,
  device: Device,
  path = "/",
  options: { readonly callback?: string; readonly later?: number } = {},
) => {
  unmountApps();
  const seen: Seen = { redirects: [], requests: [] };
  const clock = createManualClock();
  const source = withKushiServer(fakeVaultSource({}), {
    copyMark,
    appOrigin: APP_ORIGIN,
    fetch: loggingFetch(server.fetch, seen.requests),
    openVault: server.openVault,
    settings: device.settings,
    cache: device.cache,
    redirect: (url) => seen.redirects.push(url),
    callback: options.callback,
    now: () => Date.now() + (options.later ?? 0),
  });
  await renderApp(path, source, { clock });
  return { clock, ...seen };
};

/** The sign-in page the browser is sent to is approved, and the app opened again from there. */
const approved = async (
  server: FakeKushiServer,
  device: Device,
  seen: Seen,
  path: string,
  later?: number,
) => {
  await expect
    .poll(() => signInProgress(seen.redirects, seen.requests))
    .toEqual(expect.objectContaining({ redirects: 1 }));
  const callback = server.approve(seen.redirects[0] ?? "");
  return open(server, device, path, { callback, ...(later === undefined ? {} : { later }) });
};

const signIn = async (server: FakeKushiServer, device: Device, path: string) => {
  const seen = await open(server, device);
  await userEvent.click(page.getByRole("button", { name: "連到 Kushi 伺服器" }));
  await userEvent.fill(page.getByRole("textbox", { name: "伺服器網址" }), server.origin);
  // Not a click on 登入: see server-mode.test.tsx (#174).
  await userEvent.keyboard("{Enter}");
  return approved(server, device, seen, path);
};

const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const editorText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");
const expectEditor = (text: string) => expect.poll(editorText, OPENED).toBe(text);
const noticeText = () =>
  Array.from(document.querySelectorAll(".notice"), (notice) => notice.textContent).join("");

/** Types `text` at the end of the open note. */
const typeAtEnd = async (text: string) => {
  await userEvent.click(
    document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor on screen"),
  );
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${text}`);
};

const textOn = async (server: FakeKushiServer, path: string) => {
  const read = await server.vault("日記本").read(notePath(path));
  if (read._tag === "Err") return undefined;
  const text = decodeUtf8(read.value.content);
  return text._tag === "Ok" ? text.value : undefined;
};

const writeOnOtherDevice = async (server: FakeKushiServer, path: string, text: string) => {
  const vault = server.vault("日記本");
  const read = await vault.read(notePath(path));
  const version = read._tag === "Ok" ? read.value.version : panic(`no ${path} on the server`);
  const written = await vault.write(notePath(path), encodeUtf8(text), version);
  if (written._tag === "Err") panic("the write failed", written.error);
};

const diaryServer = () => {
  const server = fakeKushiServer({
    vaults: { 日記本: { files: { "a.md": "# 甲\n", "b.md": "# 乙\n" } } },
  });
  servers.push(server);
  return server;
};

/** A device that opened `a.md` of the vault before, and was closed since. */
const openedBefore = async (server = diaryServer()) => {
  const device = newDevice();
  await signIn(server, device, "/n/a.md");
  await expectEditor("# 甲\n");
  await expect.element(row("b")).toBeVisible();
  unmountApps();
  return { server, device };
};

/** How many changes of each vault wait to be sent, as kept on the device. */
const waitingOn = async (server: FakeKushiServer, device: Device) => [
  ...(await serverCaches(device.cache, server.origin).vaults()).values(),
];

const signInAgain = () => page.getByRole("button", { name: "重新登入" }).first();

describe("while the server has not answered", () => {
  test("the file list and the note opened last show at once, the access token expired", async () => {
    const { server, device } = await openedBefore();
    server.holdAnswers();
    await open(server, device, "/n/a.md", { later: 2 * HOUR });
    await expectEditor("# 甲\n");
    await expect.element(row("b")).toBeVisible();
  });

  test("what changed on another device shows once it answers", async () => {
    const { server, device } = await openedBefore();
    await writeOnOtherDevice(server, "a.md", "# 甲\n在手機寫的\n");
    await server.vault("日記本").create(notePath("新的.md"), encodeUtf8(""));
    server.expireAccessTokens();
    server.holdAnswers();
    await open(server, device, "/n/a.md", { later: 2 * HOUR });
    await expectEditor("# 甲\n");

    server.answerAgain();
    await expectEditor("# 甲\n在手機寫的\n");
    await expect.element(row("新的")).toBeVisible();
  });

  test("an edit saved then is sent once it answers", async () => {
    const { server, device } = await openedBefore();
    server.holdAnswers();
    const { clock } = await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    clock.advance(1000);
    server.answerAgain();
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新");
    await expectEditor("# 甲\n新");
  });

  test("an edit saved then is still there, and sent, when the app was closed before it answered", async () => {
    const { server, device } = await openedBefore();
    server.holdAnswers();
    const { clock } = await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    clock.advance(1000);
    await expect.poll(syncState).toBe("Syncing");
    await expect.poll(() => waitingOn(server, device)).toEqual([1]);
    unmountApps();
    server.dropAnswers();

    await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n新");
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新");
  });

  /** The note, and the conflict copy (衝突副本) of it, as the server has them. */
  const bothTexts = async (server: FakeKushiServer) => {
    const listed = await server.vault("日記本").list();
    const paths = listed._tag === "Ok" ? listed.value.entries.map(({ path }) => path) : [];
    const copy = paths.find((path) => path.includes("衝突"));
    return [
      await textOn(server, "a.md"),
      copy === undefined ? undefined : await textOn(server, copy),
    ];
  };

  test("an edit saved then, to a note another device changed, keeps both texts", async () => {
    const { server, device } = await openedBefore();
    await writeOnOtherDevice(server, "a.md", "# 甲\n在手機寫的\n");
    server.holdAnswers();
    const { clock } = await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    clock.advance(1000);
    server.answerAgain();
    await expect.poll(() => bothTexts(server), OPENED).toEqual(["# 甲\n在手機寫的\n", "# 甲\n新"]);
  });

  test("what is being typed as it answers, in a note another device changed, stays, and both texts are kept", async () => {
    const { server, device } = await openedBefore();
    await writeOnOtherDevice(server, "a.md", "# 甲\n在手機寫的\n");
    server.holdAnswers();
    const { clock } = await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    server.answerAgain();
    await expect.poll(() => server.vault("日記本").subscribers()).toBe(1);
    await expectEditor("# 甲\n新");
    clock.advance(1000);
    await expect.poll(() => bothTexts(server), OPENED).toEqual(["# 甲\n在手機寫的\n", "# 甲\n新"]);
  });

  test("a vault this device kept nothing of waits for it", async () => {
    const { server, device } = await openedBefore();
    server.holdAnswers();
    // Another cache: the browser cleared it, while the sign-in is still there.
    await open(server, { ...newDevice(), settings: device.settings }, "/n/a.md");
    await expect.poll(server.heldAnswers).toBeGreaterThan(0);
    expect(document.querySelector(".breadcrumb")).toBeNull();
    expect(document.querySelector("[role=tree]")).toBeNull();
    server.answerAgain();
    await expectEditor("# 甲\n");
  });
});

describe("a sign-in that has ended", () => {
  test("says so over the vault; signed in again, the changes made meanwhile are sent", async () => {
    const { server, device } = await openedBefore();
    server.revokeAll();
    const seen = await open(server, device, "/n/a.md", { later: 2 * HOUR });
    await expect.poll(noticeText, OPENED).toContain("登入已失效");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    seen.clock.advance(1000);
    await expect.poll(syncState).toBe("Refused");
    // The rest of the vault is there to read, as far as this device kept it.
    await expect.element(row("b")).toBeVisible();

    await userEvent.click(signInAgain());
    await approved(server, device, seen, "/n/a.md", 2 * HOUR);
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新");
    await expectEditor("# 甲\n新");
    expect(noticeText()).not.toContain("登入已失效");
  });

  test("ending while the vault is open loses nothing typed, not even what is not saved yet", async () => {
    const server = diaryServer();
    const device = newDevice();
    const seen = await signIn(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    server.revokeAll();
    await typeAtEnd("新");
    seen.clock.advance(1000);
    await expect.poll(noticeText, OPENED).toContain("登入已失效");
    expect(noticeText()).not.toContain("無法儲存");
    await typeAtEnd("字");

    await userEvent.click(signInAgain());
    await approved(server, device, seen, "/n/a.md");
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新字");
  });

  test("the details of the sync status lead to signing in again too, the notice closed", async () => {
    const { server, device } = await openedBefore();
    server.revokeAll();
    const seen = await open(server, device, "/n/a.md");
    await expect.poll(noticeText, OPENED).toContain("登入已失效");
    await userEvent.click(page.getByRole("button", { name: "關閉" }));
    await expect.poll(noticeText).toBe("");
    await userEvent.click(page.getByRole("button", { name: /登入已失效/ }));
    await userEvent.click(signInAgain());
    await approved(server, device, seen, "/n/a.md");
    await expectEditor("# 甲\n");
  });

  test("the server erring on the token is not the sign-in having ended", async () => {
    const { server, device } = await openedBefore();
    server.expireAccessTokens();
    server.failTokens(true);
    await open(server, device, "/n/a.md", { later: 2 * HOUR });
    await expectEditor("# 甲\n");
    await expect.poll(server.refreshesAsked).toBeGreaterThan(0);
    await expect.poll(syncState).toBe("Offline");
    expect(noticeText()).not.toContain("登入已失效");

    server.failTokens(false);
    window.dispatchEvent(new Event("online"));
    await expect.poll(syncState, OPENED).toBe("Synced");
  });
});

describe("versions too far apart", () => {
  test("a server too old by now says to update it, over the vault", async () => {
    const { server, device } = await openedBefore();
    server.setApiVersion(0);
    await open(server, device, "/n/a.md");
    await expect.poll(noticeText, OPENED).toContain("請更新你的 Kushi 伺服器");
    await expectEditor("# 甲\n");
    await expect.poll(syncState).toBe("Refused");
    await userEvent.click(page.getByRole("button", { name: "關閉" }));
    await userEvent.click(page.getByRole("button", { name: "伺服器的版本太舊" }));
    await expect.element(page.getByText(/^請更新你的 Kushi 伺服器/)).toBeVisible();

    server.setApiVersion(1);
    window.dispatchEvent(new Event("online"));
    await expect.poll(syncState, OPENED).toBe("Synced");
  });
});

describe("a vault no longer on the server", () => {
  test("leads back to the vault list, which says why", async () => {
    const { server, device } = await openedBefore();
    server.removeVault("日記本");
    server.holdAnswers();
    await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    server.answerAgain();
    await expect.element(page.getByText(/「日記本」已經不在 kushi\.test 上/)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "在伺服器建立筆記庫…" })).toBeVisible();
  });

  test("leads back to the vault list also when the server answers at once", async () => {
    const { server, device } = await openedBefore();
    server.removeVault("日記本");
    await open(server, device, "/n/a.md");
    await expect.element(page.getByText(/「日記本」已經不在 kushi\.test 上/)).toBeVisible();
  });

  test("leads back there too when it was deleted while the server could not be reached", async () => {
    const { server, device } = await openedBefore();
    server.setOffline(true);
    await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await expect.poll(syncState).toBe("Offline");
    server.removeVault("日記本");
    server.setOffline(false);
    window.dispatchEvent(new Event("online"));
    await expect.element(page.getByText(/「日記本」已經不在 kushi\.test 上/)).toBeVisible();
  });

  test("stays open, and says why, with changes the server cannot take", async () => {
    const { server, device } = await openedBefore();
    server.removeVault("日記本");
    server.holdAnswers();
    const { clock } = await open(server, device, "/n/a.md");
    await expectEditor("# 甲\n");
    await typeAtEnd("新");
    clock.advance(1000);
    await expect.poll(() => waitingOn(server, device)).toEqual([1]);
    server.answerAgain();
    await expect.poll(noticeText, OPENED).toContain("「日記本」已經不在 kushi.test 上");
    await expectEditor("# 甲\n新");

    // Opened again before they were copied, they are still there.
    await open(server, device, "/n/a.md");
    await expect.poll(noticeText, OPENED).toContain("「日記本」已經不在 kushi.test 上");
    await expectEditor("# 甲\n新");
  });
});
