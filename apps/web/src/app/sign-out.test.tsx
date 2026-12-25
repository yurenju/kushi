// 登出: signing out of the Kushi server on the settings page. What this
// device kept of the server's vaults goes, and changes not sent yet are told
// of first.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { attachmentDatabaseOf, indexedDbAttachmentCache } from "../adapters/attachment-cache.ts";
import { fakeKushiServer, type FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { type SettingStore, withKushiServer } from "../adapters/kushi-server-source.ts";
import { indexedDbCache } from "../adapters/local-cache.ts";
import { indexedDbLocalCopyMemory } from "../adapters/local-copy-memory.ts";
import { memoryThumbnailCache, type ThumbnailCache } from "../adapters/thumbnail-cache.ts";
import type { VaultSource } from "../adapters/vault-source.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createSampleVault } from "@kushi/core/core/vault/sample-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { renderApp, syncState, unmountApps } from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

const APP_ORIGIN = "https://app.kushi.test";
const SCRATCH = "sign-out-tests";

type Device = {
  readonly settings: SettingStore;
  readonly stored: ReadonlyMap<string, string>;
  readonly cache: string;
  readonly copies: string;
  readonly thumbnails: { -readonly [K in keyof ThumbnailCache]: ThumbnailCache[K] };
  /** Where the page was sent, oldest first. */
  readonly redirects: string[];
};

/** What the settings hold once signed out: nothing of the server, and that the list comes first. */
const SIGNED_OUT = [["kushi-last-vault", '{"kind":"none"}']];

const databases: string[] = [];

const newDevice = (): Device => {
  const stored = new Map<string, string>();
  const cache = `sign-out-cache-${crypto.randomUUID()}`;
  const copies = `sign-out-copies-${crypto.randomUUID()}`;
  databases.push(cache, attachmentDatabaseOf(cache), copies);
  return {
    stored,
    settings: {
      read: (key) => stored.get(key),
      write: (key, value) => {
        if (value === undefined) stored.delete(key);
        else stored.set(key, value);
      },
    },
    cache,
    copies,
    thumbnails: memoryThumbnailCache(),
    redirects: [],
  };
};

afterEach(async () => {
  unmountApps();
  await Promise.all(
    databases.splice(0).map(
      (name) =>
        new Promise((resolve) => {
          indexedDB.deleteDatabase(name).onsuccess = resolve;
        }),
    ),
  );
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(SCRATCH, { recursive: true }).catch(() => undefined);
});

type VisitOptions = {
  readonly callback?: string;
  readonly local?: VaultSource;
  readonly folder?: FileSystemDirectoryHandle;
};

const visit = (server: FakeKushiServer, device: Device, options: VisitOptions = {}) => {
  const { folder } = options;
  return withKushiServer(options.local ?? fakeVaultSource({}), {
    copyMark,
    appOrigin: APP_ORIGIN,
    fetch: server.fetch,
    openVault: server.openVault,
    settings: device.settings,
    cache: device.cache,
    localCopies: indexedDbLocalCopyMemory(device.copies),
    redirect: (url) => device.redirects.push(url),
    callback: options.callback,
    reconnectWait: () => new Promise(() => undefined),
    syncDelay: 0,
    ...(folder === undefined ? {} : { picker: { showDirectoryPicker: async () => folder } }),
  });
};

const render = async (source: VaultSource, device: Device, path: string) => {
  const clock = createManualClock();
  const app = await renderApp(path, source, { clock, thumbnailCache: device.thumbnails });
  return { ...app, clock };
};

/** Signs `device` in to `server`, and opens the app at `path`. */
const signIn = async (
  server: FakeKushiServer,
  device: Device,
  path = "/settings",
  options: VisitOptions = {},
) => {
  // The page it left for the server is gone: it hears of nothing after.
  const asked: string[] = [];
  await visit(server, { ...device, redirects: asked }).server?.signIn(server.origin);
  const callback = server.approve(asked[0] ?? panic("not sent to sign in"));
  return render(visit(server, device, { ...options, callback }), device, path);
};

const signOutButton = () => page.getByRole("button", { name: "登出…" });
const dialog = () => page.getByRole("dialog", { name: "登出 kushi.test？" });
const confirm = (name = "登出") => dialog().getByRole("button", { name, exact: true });
const editorText = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (line) => line.textContent).join("\n");

const cacheOf = (device: Device, vault = "vault-1") =>
  indexedDbCache(device.cache, `https://kushi.test ${vault}`);

/** Keeps a change of the vault `vault` waiting on `device`, as made there offline. */
const leaveWaiting = (device: Device, vault: string) =>
  cacheOf(device, vault).updatePending((list) => ({
    ...list,
    changes: [{ id: "c1", type: "create", path: notePath("新.md"), text: "新", token: "t1" }],
  }));

const diary = { 日記本: { files: { "a.md": "# 甲\n", "b.md": "# 乙\n" } } };

const typeOffline = async (
  server: FakeKushiServer,
  { clock }: { readonly clock: ReturnType<typeof createManualClock> },
) => {
  await expect.poll(editorText).toBe("# 甲\n");
  await expect.poll(syncState).toBe("Synced");
  server.setOffline(true);
  await userEvent.click(document.querySelector(".kushi-editor-text") ?? panic("no editor"));
  await userEvent.keyboard("{ControlOrMeta>}{Home}{/ControlOrMeta}新");
  await expect.poll(editorText).toBe("# 新甲\n");
  clock.advance(1000);
};

describe("signing out", () => {
  test("ends this device's sign-in on the server, clears what it kept, and starts again", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    const elsewhere = newDevice();
    await signIn(server, elsewhere);
    unmountApps();
    const { router } = await signIn(server, device, "/n/a.md");
    await expect.poll(editorText).toBe("# 甲\n");
    await expect.poll(() => cacheOf(device).readNote(notePath("a.md"))).toBeDefined();
    await device.thumbnails.write("hash", { _tag: "None" });
    const attachments = indexedDbAttachmentCache(attachmentDatabaseOf(device.cache));
    await attachments.write("hash", new Uint8Array([1]));
    expect(await attachments.read("hash")).toBeDefined();
    await router.navigate({ to: "/settings" });

    await userEvent.click(signOutButton());
    await expect.element(dialog()).toMatchTextContent(/伺服器上的筆記不受影響/);
    await userEvent.click(confirm());

    await expect.poll(() => device.redirects).toEqual(["/"]);
    expect(server.signedInDevices()).toBe(1);
    expect(await cacheOf(device).readNote(notePath("a.md"))).toBeUndefined();
    expect(await cacheOf(device).readListing()).toBeUndefined();
    expect(await device.thumbnails.read("hash")).toBeUndefined();
    expect(await attachments.read("hash")).toBeUndefined();
    expect([...device.stored]).toEqual(SIGNED_OUT);
    expect(localStorage.getItem("kushi-recent-notes:日記本")).toBeNull();

    unmountApps();
    // Not a folder opened before the server's vault, though the browser still allows it.
    const local = {
      ...fakeVaultSource({ folders: [{ name: "本機" }] }),
      start: async () => ({ _tag: "Ready", vault: createSampleVault() }) as const,
    };
    await render(visit(server, device, { local }), device, "/");
    await expect.element(page.getByRole("button", { name: "連到 Kushi 伺服器" })).toBeVisible();
  });

  test("取消 changes nothing", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);

    await userEvent.click(signOutButton());
    await userEvent.click(confirm("取消"));

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(server.signedInDevices()).toBe(1);
    expect(device.redirects).toEqual([]);
  });

  test("keeps what this device remembers of a folder on this computer", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    localStorage.setItem("kushi-recent-notes:本機", '["x.md"]');
    localStorage.setItem("kushi-recent-notes:伺服器上另一個", '["y.md"]');
    localStorage.setItem("kushi-theme", "dark");
    await signIn(server, device, "/settings", {
      local: fakeVaultSource({ folders: [{ name: "本機" }] }),
    });
    await userEvent.click(page.getByRole("button", { name: "日記本" }));

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());

    await expect.poll(() => device.redirects).toEqual(["/"]);
    expect(localStorage.getItem("kushi-recent-notes:本機")).toBe('["x.md"]');
    expect(localStorage.getItem("kushi-recent-notes:伺服器上另一個")).toBeNull();
    expect(localStorage.getItem("kushi-theme")).toBe("dark");
  });

  test("works offline, saying that the account page still lists this device", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    const app = await signIn(server, device, "/n/a.md");
    await typeOffline(server, app);
    await app.router.navigate({ to: "/settings" });

    await userEvent.click(signOutButton());
    await expect.element(dialog()).toMatchTextContent(/現在連不到伺服器/);
    await userEvent.click(confirm("放棄修改並登出"));

    await expect.poll(() => device.redirects).toEqual(["/"]);
    expect([...device.stored]).toEqual(SIGNED_OUT);
    expect(server.signedInDevices()).toBe(1);
  });

  test("the browser refusing to delete what is kept, the device stays signed in, and a notice says so", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);
    const refused = vi.spyOn(IDBObjectStore.prototype, "delete").mockImplementation(function abort(
      this: IDBObjectStore,
    ) {
      this.transaction.abort();
      return this.clear();
    });

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());

    await expect.element(page.getByText(/還沒有登出/)).toBeVisible();
    refused.mockRestore();
    expect(device.redirects).toEqual([]);
    expect(server.signedInDevices()).toBe(1);
  });

  test("under way, it cannot be closed, so nothing is typed behind it", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);
    device.thumbnails.clear = () => new Promise(() => undefined);

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());
    await expect.element(confirm("正在登出…")).toBeDisabled();
    await expect.element(confirm("取消")).toBeDisabled();
    await userEvent.keyboard("{Escape}{Escape}");

    await expect.element(dialog()).toBeVisible();
  });

  test("a token refreshed in another tab meanwhile does not sign the device in again", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const asked: string[] = [];
    const other = withKushiServer(fakeVaultSource({}), {
      copyMark,
      appOrigin: APP_ORIGIN,
      fetch: async (url, init) => {
        const response = await server.fetch(url, init);
        if (url.endsWith("/oauth/token")) {
          asked.push(url);
          await held;
        }
        return response;
      },
      openVault: server.openVault,
      settings: device.settings,
      cache: device.cache,
      redirect: () => undefined,
      now: () => Date.now() + 2 * 60 * 60 * 1000,
      exclusively: (refresh) => refresh(),
    });
    const listing = other.list();
    await expect.poll(() => asked).toHaveLength(1);

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());
    await expect.poll(() => device.redirects).toEqual(["/"]);
    answer();
    await listing;

    expect([...device.stored]).toEqual(SIGNED_OUT);
  });

  test("another tab on the server's vault starts again too, keeping nothing more", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);
    const otherTab: string[] = [];
    const other = visit(server, { ...device, redirects: otherTab });
    const started = await other.start();
    const vault =
      started._tag === "Ready" ? started.vault : panic("the other tab did not open the vault");

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());

    await expect.poll(() => device.redirects).toEqual(["/"]);
    await expect.poll(() => otherTab).toEqual(["/"]);
    await vault.createNote(notePath("晚.md"), "晚");
    expect((await cacheOf(device).readPending())?.changes).toEqual([]);
  });

  test("another tab on a folder on this computer stays as it is", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    await signIn(server, device);
    const otherTab: string[] = [];
    const local = fakeVaultSource({ folders: [{ name: "本機" }] });
    const other = visit(
      server,
      { ...device, redirects: otherTab },
      {
        local: {
          ...local,
          openFolder: async () => ({ _tag: "Resumed", vault: createSampleVault() }),
        },
      },
    );
    await other.openFolder("fake-1");

    await userEvent.click(signOutButton());
    await userEvent.click(confirm());

    await expect.poll(() => device.redirects).toEqual(["/"]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(otherTab).toEqual([]);
    // Its list may still show the server's vaults: choosing one starts it again.
    void other.server?.choose({ id: "vault-1", name: "日記本" });
    expect(otherTab).toEqual(["/"]);
  });
});

describe("changes not sent yet", () => {
  test("are told of first, and stay when the person does not go on", async () => {
    const server = fakeKushiServer({ vaults: diary });
    const device = newDevice();
    const app = await signIn(server, device, "/n/a.md");
    await typeOffline(server, app);
    await app.router.navigate({ to: "/settings" });

    await userEvent.click(signOutButton());
    await expect.element(dialog()).toMatchTextContent(/有 1 個修改還沒送到伺服器，登出就會消失/);
    await expect.element(confirm("放棄修改並登出")).toBeVisible();
    await userEvent.click(confirm("取消"));

    expect((await cacheOf(device).readPending())?.changes).toHaveLength(1);
    expect(device.redirects).toEqual([]);
  });

  test("of another vault on the server are told of too", async () => {
    const server = fakeKushiServer({ vaults: { ...diary, 工作: { files: {} } } });
    const device = newDevice();
    await signIn(server, device);
    await userEvent.click(page.getByRole("button", { name: "日記本" }));
    await leaveWaiting(device, "vault-2");

    await userEvent.click(signOutButton());

    await expect
      .element(dialog())
      .toMatchTextContent(/其他筆記庫有 1 個修改還沒送到伺服器，登出就會消失/);
    await expect.element(confirm("放棄修改並登出")).toBeVisible();
  });

  test("made in another tab while the question is open are told of before going on", async () => {
    const server = fakeKushiServer({ vaults: { ...diary, 工作: { files: {} } } });
    const device = newDevice();
    await signIn(server, device);
    await userEvent.click(page.getByRole("button", { name: "日記本" }));
    await userEvent.click(signOutButton());
    await expect.element(confirm()).toBeEnabled();
    await leaveWaiting(device, "vault-2");

    await userEvent.click(confirm());

    await expect.element(confirm("放棄修改並登出")).toBeVisible();
    expect(device.redirects).toEqual([]);
  });
});

test("a folder on this computer keeps its files, and syncs again once picked after signing in", async () => {
  const server = fakeKushiServer({ vaults: diary });
  const device = newDevice();
  const root = await navigator.storage.getDirectory();
  const scratch = await root.getDirectoryHandle(SCRATCH, { create: true });
  const folder = await scratch.getDirectoryHandle(crypto.randomUUID(), { create: true });
  await signIn(server, device, "/settings", { folder });
  const offlineAccess = page.getByRole("button", { name: /^離線存取/ });
  const pick = async () => {
    await userEvent.click(offlineAccess);
    await userEvent.click(page.getByRole("radio", { name: /^同步到電腦上的目錄/ }));
    await userEvent.click(page.getByRole("button", { name: "選擇目錄…" }));
    await expect
      .element(offlineAccess, { timeout: 5000 })
      .toHaveAccessibleName("離線存取 同步到電腦上的目錄 更改…");
    await expect.poll(syncState, { timeout: 5000 }).toBe("Synced");
  };
  await pick();

  await userEvent.click(signOutButton());
  await expect.element(dialog()).toMatchTextContent(`電腦上的「${folder.name}」目錄`);
  await userEvent.click(confirm());
  await expect.poll(() => device.redirects).toEqual(["/"]);

  expect(await (await (await folder.getFileHandle("a.md")).getFile()).text()).toBe("# 甲\n");
  expect([...device.stored]).toEqual(SIGNED_OUT);
  unmountApps();
  device.redirects.length = 0;
  await signIn(server, device, "/settings", { folder });
  await expect.element(offlineAccess).toHaveAccessibleName("離線存取 只存看過的筆記 更改…");
  await pick();
});

test.each([
  [
    "en",
    "Sign out…",
    "Sign out of kushi.test?",
    "1 change hasn’t reached the server yet and will be lost if you sign out.",
    "Discard changes and sign out",
  ],
  [
    "ja",
    "サインアウト…",
    "kushi.test からサインアウトしますか？",
    "サーバーに未送信の変更が 1 件あります。サインアウトすると失われます。",
    "変更を破棄してサインアウト",
  ],
] as const)(
  "in %s it asks and warns in that language",
  async (language, ask, title, warning, button) => {
    await showIn(language);
    const server = fakeKushiServer({ vaults: diary });
    const app = await signIn(server, newDevice(), "/n/a.md");
    await typeOffline(server, app);
    await app.router.navigate({ to: "/settings" });
    await userEvent.click(page.getByRole("button", { name: ask }));
    const asked = page.getByRole("dialog", { name: title });
    await expect.element(asked.getByText(warning)).toBeVisible();
    await expect.element(asked.getByRole("button", { name: button })).toBeEnabled();
  },
);
