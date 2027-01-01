// Deleting a vault on the Kushi server and restoring it (#805), from the vault
// list and as another device that has it open finds out. In a browser: what
// waits to be sent is in IndexedDB, and the dialog, the menu and where the
// focus goes are the browser's.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attachmentDatabaseOf, indexedDbAttachmentCache } from "../adapters/attachment-cache.ts";
import { fakeKushiServer, type FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { type SettingStore, withKushiServer } from "../adapters/kushi-server-source.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import {
  chooseInVaultMenu,
  loggingFetch,
  renderApp,
  showFileTreeIn,
  signInProgress,
  syncState,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { sha256Hex } from "@kushi/core/lib/sha256/index.ts";
import { serverCaches } from "../adapters/local-cache.ts";
import { copyMark } from "./vault/file-names.ts";

const APP_ORIGIN = "https://app.kushi.test";
/** How long a poll waits for a note to open: that reads IndexedDB, slow on a busy machine. */
const OPENED = { timeout: 10_000 };

/** The IndexedDB databases the tests made, deleted after each test. */
const databases: string[] = [];

beforeEach(() => showFileTreeIn("日記本", "工作"));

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

/** How many changes of each vault wait to be sent, as kept on the device. */
const waitingOn = async (server: FakeKushiServer, device: Device) => [
  ...(await serverCaches(device.cache, server.origin).vaults()).values(),
];

const button = (name: string) => page.getByRole("button", { name, exact: true });
const vaultRow = (name: string) => page.getByRole("button", { name, exact: true });
const names = () => textsOf(".vault-list-open .vault-list-name");

const twoVaults = () => {
  const server = fakeKushiServer({
    vaults: {
      日記本: { files: { "a.md": "# 甲\n", "b.md": "# 乙\n", "圖.png": "x" } },
      工作: { files: { "會議.md": "" } },
    },
  });
  servers.push(server);
  return server;
};

/** A device signed in to a server with two vaults, on the vault list. */
const onTheList = async () => {
  const server = twoVaults();
  const device = newDevice();
  await signIn(server, device, "/");
  await expect.element(vaultRow("工作")).toBeVisible();
  return { server, device };
};

/** A device with `a.md` of 日記本 open. */
const noteOpen = async () => {
  const { server, device } = await onTheList();
  await userEvent.click(vaultRow("日記本"));
  await expect.element(row("a")).toBeVisible();
  const seen = await open(server, device, "/n/a.md");
  await expectEditor("# 甲\n");
  return { server, device, ...seen };
};

const openMenuOf = async (name: string) => {
  const more = [...document.querySelectorAll(".vault-list-row")]
    .find((each) => each.querySelector(".vault-list-name")?.textContent === name)
    ?.querySelector<HTMLElement>(".vault-list-more");
  await userEvent.click(more ?? panic(`no ⋯ for ${name}`));
};
const menuItem = (name: string) => page.getByRole("menuitem", { name });
const dialog = () => page.getByRole("dialog");
const dialogText = () => document.querySelector("dialog")?.textContent;
const confirm = () => dialog().getByRole("button", { name: "刪除筆記庫" });

const askToDelete = async (name: string) => {
  await openMenuOf(name);
  await userEvent.click(menuItem("刪除筆記庫…"));
  await expect.element(dialog()).toBeVisible();
};

const deleteVault = async (name: string) => {
  await askToDelete(name);
  await userEvent.fill(dialog().getByRole("textbox"), name);
  await expect.element(confirm()).toBeEnabled();
  await userEvent.click(confirm());
  await expect.element(page.getByText(`已刪除「${name}」，30 天內可以還原。`)).toBeVisible();
};

const deletedRows = () => textsOf(".vault-list-deleted-row");
const showDeleted = (count: number) => userEvent.click(button(`最近刪除的筆記庫（${count}）`));

const goneTitle = () => page.getByRole("heading", { name: "「日記本」已經被刪除" });

describe("deleting a vault from the vault list", () => {
  test("says what is in it, and asks for its name to be typed first", async () => {
    await onTheList();
    await askToDelete("日記本");
    await expect.poll(dialogText).toContain("刪除筆記庫「日記本」？");
    await expect.poll(dialogText).toContain("裡面有 2 篇筆記和 1 個其他檔案，會從每台裝置上消失。");
    expect(dialogText()).not.toContain("任務");
    expect(document.querySelector(".dialog-warning")).toBeNull();
    await expect.element(confirm()).toBeDisabled();
    await userEvent.fill(dialog().getByRole("textbox", { name: "輸入「日記本」來確認" }), "日記");
    await expect.element(confirm()).toBeDisabled();
    await userEvent.fill(dialog().getByRole("textbox"), " 日記本 ");
    await expect.element(confirm()).toBeEnabled();
  });

  test("warns of the articles that stay on the website", async () => {
    const { server } = await onTheList();
    server.setContents({ published: 3, tasks: 212, notes: 2140 });
    await askToDelete("日記本");
    await expect.poll(dialogText).toContain("有 3 篇文章發布在網站上");
    await expect.poll(dialogText).toContain("2,140 篇筆記、1 個其他檔案和 212 個任務");
  });

  test("takes it off the list, where it can be restored from, and 復原 brings it back at once", async () => {
    const { server } = await onTheList();
    await deleteVault("日記本");
    expect(server.vaultNames()).toEqual({ there: ["工作"], deleted: ["日記本"] });
    await expect.poll(names).toEqual(["工作"]);
    await expect.element(button("最近刪除的筆記庫（1）")).toHaveFocus();
    await userEvent.click(button("復原"));
    await expect.element(page.getByText("已還原「日記本」。")).toBeVisible();
    await expect.element(vaultRow("日記本")).toHaveFocus();
    expect(document.querySelector(".vault-list-deleted")).toBeNull();
  });

  test("its name can be used at once; restored then, it has another", async () => {
    const { server } = await onTheList();
    await deleteVault("工作");
    await userEvent.click(button("在伺服器建立筆記庫…"));
    await userEvent.fill(page.getByRole("textbox", { name: "筆記庫名稱" }), "工作");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.querySelector(".app-shell")).not.toBeNull();
    await chooseInVaultMenu("切換筆記庫…");
    await showDeleted(1);
    expect(deletedRows()).toEqual(["工作30 天後永久刪除還原"]);
    await userEvent.click(button("還原「工作」"));
    await expect.element(page.getByText("已還原「工作 2」。")).toBeVisible();
    await expect.poll(names).toContain("工作 2");
    expect(server.vaultNames().there).toContain("工作");
  });

  test("a vault opened while another is being restored stays open", async () => {
    const { server } = await onTheList();
    await userEvent.click(vaultRow("工作"));
    await expect.element(row("會議")).toBeVisible();
    server.deleteVault("日記本");
    await chooseInVaultMenu("切換筆記庫…");
    await showDeleted(1);
    server.holdAnswers();
    await userEvent.click(button("還原「日記本」"));
    await userEvent.click(vaultRow("工作"));
    await expect.element(row("會議")).toBeVisible();
    server.answerAgain();
    await expect.poll(() => server.vaultNames().there).toContain("日記本");
    // The list is asked for after that: time for its answer to come.
    await new Promise((resolve) => setTimeout(resolve, 200));
    await expect.element(row("會議")).toBeVisible();
    expect(document.querySelector(".vault-list")).toBeNull();
  });

  test("the next start does not come back to it", async () => {
    const { server, device } = await noteOpen();
    await chooseInVaultMenu("切換筆記庫…");
    await expect.element(vaultRow("工作")).toBeVisible();
    await deleteVault("日記本");
    await open(server, device);
    await expect.poll(() => document.querySelector(".app-shell, .vault-list")).not.toBeNull();
    expect(goneTitle().query()).toBeNull();
  });

  test("the server failing says so, and nothing changes", async () => {
    const { server } = await onTheList();
    await askToDelete("日記本");
    await userEvent.fill(dialog().getByRole("textbox"), "日記本");
    await expect.element(confirm()).toBeEnabled();
    server.setOffline(true);
    await userEvent.click(confirm());
    await expect.poll(dialogText).toContain("無法刪除筆記庫。請再試一次。");
    server.setOffline(false);
    expect(server.vaultNames().there).toEqual(["日記本", "工作"]);
  });

  test("offline it is off, as is restoring, and both say why", async () => {
    const { server } = await onTheList();
    server.deleteVault("工作");
    await deleteVault("日記本");
    const online = Object.getOwnPropertyDescriptor(Navigator.prototype, "onLine");
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    window.dispatchEvent(new Event("offline"));
    try {
      await showDeleted(2);
      await expect.element(button("還原「日記本」")).toBeDisabled();
      await expect.element(page.getByText("離線時不能還原筆記庫。")).toBeVisible();
      Reflect.deleteProperty(navigator, "onLine");
      window.dispatchEvent(new Event("online"));
      await userEvent.click(button("還原「日記本」"));
      await expect.element(vaultRow("日記本")).toBeVisible();
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
      window.dispatchEvent(new Event("offline"));
      await openMenuOf("日記本");
      await expect.element(menuItem("刪除筆記庫…")).toHaveAttribute("aria-disabled", "true");
      await expect.element(page.getByText("離線時不能刪除筆記庫。")).toBeVisible();
    } finally {
      Reflect.deleteProperty(navigator, "onLine");
      expect(online).toBeDefined();
    }
  });

  test("a server from before vaults could be deleted is not asked to", async () => {
    const { server, device } = await onTheList();
    server.setWithoutDeleting();
    await open(server, device);
    await expect.element(vaultRow("日記本")).toBeVisible();
    await openMenuOf("日記本");
    await expect.element(menuItem("離線存取…")).toBeVisible();
    expect(menuItem("刪除筆記庫…").query()).toBeNull();
  });
});

describe("a vault open here, deleted on another device", () => {
  test("gives way to a screen that says when and where, and leads to the list", async () => {
    const { server, device, clock } = await noteOpen();
    server.deleteVault("日記本", { at: clock.now() });
    window.dispatchEvent(new Event("focus"));
    await expect.element(goneTitle()).toBeVisible();
    await expect
      .element(
        page.getByText(/^今天 \d\d:\d\d 在「Windows 上的 Chrome」刪除的，30 天內可以還原。$/),
      )
      .toBeVisible();
    expect(document.querySelector(".dialog-warning")).toBeNull();
    await userEvent.click(button("回到筆記庫清單"));
    await expect.poll(names).toEqual(["工作"]);
    await open(server, device);
    await expect.poll(() => document.querySelector(".app-shell, .vault-list")).not.toBeNull();
    expect(goneTitle().query()).toBeNull();
  });

  test("changes never sent are kept, told of, and sent once it is restored from there", async () => {
    const { server, device, clock } = await noteOpen();
    server.setOffline(true);
    await typeAtEnd("新");
    clock.advance(1000);
    await expect.poll(syncState).toBe("Offline");
    await expect.poll(() => waitingOn(server, device)).toContain(1);
    server.deleteVault("日記本");
    server.setOffline(false);
    window.dispatchEvent(new Event("online"));
    await expect.element(goneTitle()).toBeVisible();
    await expect
      .element(page.getByText(/^這台裝置有 1 篇筆記的修改還沒送到伺服器。/))
      .toBeVisible();
    await userEvent.click(button("還原筆記庫"));
    await expect.poll(() => document.querySelector(".app-shell")).not.toBeNull();
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新");
  });

  test("what was typed just before, not saved yet, is among them", async () => {
    const { server } = await noteOpen();
    await typeAtEnd("新");
    await expectEditor("# 甲\n新");
    server.deleteVault("日記本");
    window.dispatchEvent(new Event("focus"));
    await expect.element(goneTitle()).toBeVisible();
    await expect.element(page.getByText(/^這台裝置有 1 篇筆記的修改/)).toBeVisible();
    server.restoreVault("日記本");
    // Restored on another device: coming back finds it there, and opens it.
    window.dispatchEvent(new Event("focus"));
    await expect.poll(() => textOn(server, "a.md"), OPENED).toBe("# 甲\n新");
    await expect.poll(() => document.querySelector(".app-shell")).not.toBeNull();
  });

  test("deleted while Kushi was closed, the start says so too", async () => {
    const { server, device } = await noteOpen();
    unmountApps();
    server.deleteVault("日記本");
    await open(server, device, "/n/a.md");
    await expect.element(goneTitle()).toBeVisible();
    // Another cache: the browser cleared it, while the sign-in is still there.
    await open(server, { ...newDevice(), settings: device.settings }, "/n/a.md");
    await expect.element(goneTitle()).toBeVisible();
    await userEvent.click(button("還原筆記庫"));
    await expect.element(row("a")).toBeVisible();
  });

  test("after 30 days what this device kept of it goes, and nothing of the others", async () => {
    const { server, device, clock } = await noteOpen();
    server.setOffline(true);
    await typeAtEnd("新");
    clock.advance(1000);
    await expect.poll(() => waitingOn(server, device)).toContain(1);
    server.deleteVault("日記本");
    server.setOffline(false);
    window.dispatchEvent(new Event("online"));
    await expect.element(goneTitle()).toBeVisible();
    const kept = () => serverCaches(device.cache, server.origin).vaults();
    expect([...(await kept()).keys()]).toContain("vault-1");
    await userEvent.click(button("回到筆記庫清單"));
    await userEvent.click(vaultRow("工作"));
    await expect.element(row("會議")).toBeVisible();
    await expect.poll(async () => [...(await kept()).keys()]).toContain("vault-2");
    const attachments = indexedDbAttachmentCache(attachmentDatabaseOf(device.cache));
    const picture = encodeUtf8("a picture");
    const hash = sha256Hex(picture);
    await attachments.write(hash, picture);
    expect(await attachments.read(hash)).toBeDefined();
    server.purgeVaults();
    await chooseInVaultMenu("切換筆記庫…");
    await expect.element(vaultRow("工作")).toBeVisible();
    await expect.poll(async () => [...(await kept()).keys()]).toEqual(["vault-2"]);
    await expect.poll(() => attachments.read(hash)).toBeUndefined();
    expect(document.querySelector(".vault-list-deleted")).toBeNull();
  });
});

describe("taking a folder on this computer off the vault list", () => {
  const onFolders = () =>
    renderApp(
      "/",
      fakeVaultSource({ folders: [{ name: "測試" }, { name: "老家照片" }, { name: "食譜" }] }),
    );

  test("從清單移除 takes it off at once, and 復原 puts it back in its place", async () => {
    await onFolders();
    await expect.poll(names).toEqual(["測試", "老家照片", "食譜"]);
    await openMenuOf("老家照片");
    await userEvent.click(menuItem("從清單移除"));
    await expect
      .element(page.getByText("已從清單移除「老家照片」。電腦上的檔案沒有變。"))
      .toBeVisible();
    await expect.poll(names).toEqual(["測試", "食譜"]);
    await expect.element(vaultRow("食譜")).toHaveFocus();
    await userEvent.click(button("復原"));
    await expect.poll(names).toEqual(["測試", "老家照片", "食譜"]);
    await expect.element(vaultRow("老家照片")).toHaveFocus();
  });
});
