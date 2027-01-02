// 同步到電腦上的目錄 (the Local Copy, 本機副本): a vault on a server kept as
// real files in a folder on this computer, synced while Kushi is open. The
// folder is a folder in the origin private file system, handed to the app
// by a directory picker that answers at once.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { fakeKushiServer, type FakeKushiServer } from "../adapters/fake-kushi-server.ts";
import { gitBlobOf } from "../adapters/sha256.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import {
  type OpenServerVault,
  type SettingStore,
  withKushiServer,
} from "../adapters/kushi-server-source.ts";
import { indexedDbLocalCopyMemory, type LocalCopyMemory } from "../adapters/local-copy-memory.ts";
import type { DirectoryPicker } from "../adapters/local-vault-source.ts";
import type { VaultSource } from "../adapters/vault-source.ts";
import { emptySettingsFile, writeSettingsFile } from "@kushi/core/core/settings/index.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { err, panic } from "@kushi/core/lib/result/index.ts";
import { decodeUtf8, encodeUtf8 } from "@kushi/core/lib/utf8/index.ts";
import { sha256Hex } from "@kushi/core/lib/sha256/index.ts";
import {
  parseLocalBinding,
  parseLocalSyncState,
  localStateText,
} from "@kushi/core/sync/local-state.ts";
import {
  DEFAULT_IGNORE_TEXT,
  type MemoryServerSeed,
  NO_REPORT_STATE,
  ServerFailed,
  ServerUnreachable,
  type SizeLimits,
  TooLarge,
} from "@kushi/core/sync/index.ts";
import { fakePublishing } from "@kushi/core/workflows/publishing/fake-publishing.ts";
import { REPO, SET_UP } from "@kushi/core/workflows/publishing/publishing-testing.ts";
import { isWebp, photo } from "../adapters/webp-testing.ts";
import { mouse } from "../editor/view/testing.ts";
import { solidPng } from "../editor/view/solid-png.ts";
import { canvasSnapshot, inPane, settled } from "./canvas/snapshot.ts";
import { publishScreen, says } from "./publishing/testing.ts";
import { clickBeside, panes, treeRow } from "./panes-testing.ts";
import {
  chooseInVaultMenu,
  previewsShown,
  renderApp,
  showFileTreeIn,
  signInProgress,
  syncState,
  unmountApps,
  runInPalette,
  untilShown,
} from "./testing.tsx";
import { thumbnailsShown } from "./thumbnail-testing.ts";
import { storeSidebarView } from "./vault/sidebar-view.ts";
import { copyMark } from "./vault/file-names.ts";

const APP_ORIGIN = "https://app.kushi.test";
const SCRATCH = "local-copy-tests";

/** The IndexedDB databases the tests made, deleted after each test. */
const databases: string[] = [];

const deleteDatabase = (name: string) =>
  new Promise((resolve) => {
    indexedDB.deleteDatabase(name).onsuccess = resolve;
  });

// These tests work in the file tree, which the sidebar shows once chosen.
beforeEach(() => showFileTreeIn("日記本"));

afterEach(async () => {
  vi.useRealTimers();
  unmountApps();
  // The folders the file tree keeps open, by vault.
  localStorage.clear();
  await Promise.all(databases.splice(0).map(deleteDatabase));
  // A sync of the app just unmounted may still be writing. Each runs under
  // its vault's Web Lock: holding them all waits for it to end, and keeps
  // another from starting until the folders are gone.
  await holdingAll(syncLocks.splice(0), async () => {
    await (
      await navigator.storage.getDirectory()
    )
      .removeEntry(SCRATCH, { recursive: true })
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === "NotFoundError")) {
          panic("the test folders could not be removed", cause);
        }
      });
  });
});

/** The Web Locks the tests' Local Copies sync under, one per vault on each server made. */
const syncLocks: string[] = [];

/** Runs `run` holding every lock in `names`. */
const holdingAll = (names: readonly string[], run: () => Promise<void>): Promise<void> => {
  const [name, ...others] = names;
  return name === undefined ? run() : navigator.locks.request(name, () => holdingAll(others, run));
};

const memorySettings = (): SettingStore => {
  const stored = new Map<string, string>();
  return {
    read: (key) => stored.get(key),
    write: (key, value) => {
      if (value === undefined) stored.delete(key);
      else stored.set(key, value);
    },
  };
};

/** One computer: its settings, its databases, and the folder its picker gives. */
type Device = {
  readonly settings: SettingStore;
  readonly cache: string;
  readonly copies: string;
  readonly folder: FileSystemDirectoryHandle;
  /** What the browser says when asked for the folder again; `prompt` after Chrome restarts. */
  readonly permission: { state: PermissionState };
};

const newDevice = async (name = "日記本"): Promise<Device> => {
  const cache = `kushi-cache-test-${crypto.randomUUID()}`;
  const copies = `kushi-copies-test-${crypto.randomUUID()}`;
  databases.push(cache, copies);
  const scratch = await (
    await navigator.storage.getDirectory()
  ).getDirectoryHandle(SCRATCH, { create: true });
  const box = await scratch.getDirectoryHandle(crypto.randomUUID(), { create: true });
  const folder = await box.getDirectoryHandle(name, { create: true });
  return { settings: memorySettings(), cache, copies, folder, permission: { state: "granted" } };
};

/**
 * The device's remembered folders, each handed back answering permission
 * as `device.permission` says; asked for it, the person allows it.
 */
const permissionAsking = (device: Device): LocalCopyMemory => {
  const memory = indexedDbLocalCopyMemory(device.copies);
  return {
    ...memory,
    recall: async (server, vault) => {
      const recalled = await memory.recall(server, vault);
      if (recalled._tag === "Ok" && recalled.value !== undefined) {
        Object.defineProperties(recalled.value, {
          queryPermission: { value: async () => device.permission.state },
          requestPermission: {
            value: async () => {
              device.permission.state = "granted";
              return "granted";
            },
          },
        });
      }
      return recalled;
    },
  };
};

/** No look at the folder comes by itself while a test runs: `lookNow` has one come. */
const NO_LOOKS = 3_600_000;

const pickerOf = (device: Device): DirectoryPicker => ({
  showDirectoryPicker: async () => device.folder,
});

const visit = (
  server: FakeKushiServer,
  device: Device,
  options: {
    readonly callback?: string;
    readonly redirects?: string[];
    readonly picker?: DirectoryPicker;
    readonly openVault?: OpenServerVault;
    readonly lookEvery?: number;
  } = {},
): VaultSource =>
  withKushiServer(fakeVaultSource({}), {
    copyMark,
    appOrigin: APP_ORIGIN,
    fetch: server.fetch,
    openVault: options.openVault ?? server.openVault,
    settings: device.settings,
    cache: device.cache,
    redirect: (url) => options.redirects?.push(url),
    callback: options.callback,
    picker: options.picker ?? pickerOf(device),
    localCopies: permissionAsking(device),
    syncDelay: 0,
    lookEvery: options.lookEvery ?? NO_LOOKS,
  });

const signIn = async (
  server: FakeKushiServer,
  device: Device,
  options: {
    readonly picker?: DirectoryPicker;
    readonly openVault?: OpenServerVault;
    readonly lookEvery?: number;
  } = {},
) => {
  const redirects: string[] = [];
  await renderApp("/", visit(server, device, { redirects, ...options }));
  await userEvent.click(page.getByRole("button", { name: "連到 Kushi 伺服器" }));
  await userEvent.fill(page.getByRole("textbox", { name: "伺服器網址" }), server.origin);
  // Enter in the address field, not a click on 登入: in Firefox under Playwright the
  // click's mousedown is sometimes lost after a fill, so the form never submits (#174).
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => signInProgress(redirects, []))
    .toEqual(expect.objectContaining({ redirects: 1 }));
  const callback = server.approve(redirects[0] ?? "");
  unmountApps();
  const clock = createManualClock();
  await renderApp("/", visit(server, device, { callback, ...options }), { clock });
  // Signing in goes on after the first render: what a test does next is for the vault, open.
  await untilShown(() => document.querySelector(".app-shell") !== null);
  return { clock };
};

const comeBack = async (
  server: FakeKushiServer,
  device: Device,
  path = "/",
  openVault: OpenServerVault = server.openVault,
) => {
  unmountApps();
  const clock = createManualClock();
  await renderApp(path, visit(server, device, { openVault }), { clock });
  return { clock };
};

const SYNC_TO_FOLDER = "同步到電腦上的目錄";

/** How long a poll waits for a sync: it reads and writes a real folder, slow on a busy machine. */
const SYNCED = { timeout: 5000 };

const openOfflineAccess = async () => {
  await runInPalette("離線存取");
};

/** 離線存取… → 同步到電腦上的目錄 → 選擇目錄…, the picker answering with the device's folder. */
const syncToFolder = async () => {
  await openOfflineAccess();
  await userEvent.click(page.getByRole("radio", { name: new RegExp(`^${SYNC_TO_FOLDER}`) }));
  await userEvent.click(page.getByRole("button", { name: "選擇目錄…" }));
};

/**
 * Runs `act`, which has the app open the vault from somewhere else, then
 * waits until it is open from there and synced. The vault open before already
 * is synced, and the switch makes the shell again, so waiting for that
 * alone lets the next click land on the shell about to go.
 */
const switchAndSettle = async (act: () => Promise<void>) => {
  await switchFrom(act);
  await expect.poll(syncState, SYNCED).toBe("Synced");
};

/** Runs `act`, which has the app open the vault from somewhere else, then waits until it is open from there. */
const switchFrom = async (act: () => Promise<void>) => {
  // With none there yet, the vault only opening would pass for the switch.
  const before = document.querySelector(".app-shell") ?? panic("no vault is open to switch from");
  await act();
  await expect
    .poll(() => {
      const shell = document.querySelector(".app-shell");
      return shell !== null && shell !== before;
    }, SYNCED)
    .toBe(true);
};

/** `syncToFolder`, then waits until the vault is open from the folder and synced. */
const syncToFolderAndSettle = () => switchAndSettle(syncToFolder);

/** Confirms 停止同步, then waits until the vault is open from the server and synced. */
const stopSyncAndSettle = () =>
  switchAndSettle(() =>
    userEvent.click(page.getByRole("button", { name: "停止同步", exact: true })),
  );

// The folder on the computer -------------------------------------------------

const handleAt = async (
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<FileSystemFileHandle> => {
  const segments = path.split("/");
  const name = segments.pop() ?? panic("empty path");
  let folder = root;
  for (const segment of segments) folder = await folder.getDirectoryHandle(segment);
  return folder.getFileHandle(name);
};

const bytesAt = async (root: FileSystemDirectoryHandle, path: string) =>
  new Uint8Array(await (await (await handleAt(root, path)).getFile()).arrayBuffer());

const textAt = async (root: FileSystemDirectoryHandle, path: string) => {
  const text = decodeUtf8(await bytesAt(root, path));
  return text._tag === "Ok" ? text.value : panic("not UTF-8");
};

const writeAt = async (root: FileSystemDirectoryHandle, path: string, text: string) => {
  const segments = path.split("/");
  const name = segments.pop() ?? panic("empty path");
  let folder = root;
  for (const segment of segments) {
    folder = await folder.getDirectoryHandle(segment, { create: true });
  }
  const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await writable.write(text);
  await writable.close();
};

/**
 * Has Kushi look at the folder at once for what another program changed
 * there, as coming back to Kushi does. A look now and then may come between
 * two of a test's writes, and the next waits ten times what the last took:
 * seconds, on a busy machine.
 */
const lookNow = () => window.dispatchEvent(new FocusEvent("focus"));

/** Every file in the folder, its path from the root, `.kushi/local/tmp` left out. */
const filesIn = async (root: FileSystemDirectoryHandle): Promise<string[]> => {
  const files: string[] = [];
  const walk = async (folder: FileSystemDirectoryHandle, prefix: string) => {
    for await (const handle of folder.values()) {
      const path = `${prefix}${handle.name}`;
      if (handle.kind === "directory") {
        if (path !== ".kushi/local/tmp") await walk(handle, `${path}/`);
      } else files.push(path);
    }
  };
  await walk(root, "");
  return files.toSorted();
};

/** The text at `path` in the folder; undefined while it is not there. */
const textIfThere = async (root: FileSystemDirectoryHandle, path: string) =>
  (await filesIn(root)).includes(path) ? textAt(root, path) : undefined;

// The server -------------------------------------------------------------------

const textOn = async (server: FakeKushiServer, path: string) => {
  const read = await server.vault("日記本").read(notePath(path));
  if (read._tag === "Err") return undefined;
  const text = decodeUtf8(read.value.content);
  return text._tag === "Ok" ? text.value : undefined;
};

const writeOnServer = async (server: FakeKushiServer, path: string, text: string) => {
  const vault = server.vault("日記本");
  const listing = await vault.list();
  if (listing._tag === "Err") panic("list failed");
  else {
    const entry = listing.value.entries.find((each) => each.path === path);
    if (entry?.kind === "file") await vault.write(notePath(path), encodeUtf8(text), entry.version);
    else await vault.create(notePath(path), encodeUtf8(text));
  }
};

const removeAt = async (root: FileSystemDirectoryHandle, path: string) => {
  const segments = path.split("/");
  const name = segments.pop() ?? panic("empty path");
  let folder = root;
  for (const segment of segments) folder = await folder.getDirectoryHandle(segment);
  await folder.removeEntry(name);
};

/** Every path on the server, files and folders. */
const pathsOn = async (server: FakeKushiServer) => {
  const listing = await server.vault("日記本").list();
  return listing._tag === "Ok" ? listing.value.entries.map((entry) => entry.path).toSorted() : [];
};

/** The server's cursor now, to see what changes after it. */
const cursorOn = async (server: FakeKushiServer) => {
  const listing = await server.vault("日記本").list();
  return listing._tag === "Ok" ? listing.value.cursor : panic("list failed");
};

/** What changed on the server since `cursor`, as `type from→to` or `type path`. */
const changesOn = async (server: FakeKushiServer, cursor: string) => {
  const changes = await server.vault("日記本").changesSince(cursor);
  if (changes._tag === "Err") return panic("changesSince failed");
  return changes.value.changes.map((change) =>
    "from" in change ? `${change.type} ${change.from}→${change.to}` : change.type,
  );
};

const PICTURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const diary = (): Readonly<Record<string, MemoryServerSeed>> => ({
  日記本: { files: { "a.md": "# 甲\n", "日記/散步.md": "# 散步\n", "圖/p.png": PICTURE } },
});

/**
 * A server of its own for each test: a Local Copy syncs under a lock named
 * after its server and vault, and an app a test unmounted may still hold it.
 */
const newServer = (
  vaults: Readonly<Record<string, MemoryServerSeed>> = diary(),
  options: { readonly limits?: SizeLimits } = {},
) => {
  const server = fakeKushiServer({
    origin: `https://${crypto.randomUUID()}.kushi.test`,
    vaults,
    ...options,
  });
  // The fake server numbers its vaults vault-1, vault-2… in the order given.
  syncLocks.push(
    ...Object.keys(vaults).map(
      (_, index) => `kushi-local-copy ${server.origin} vault-${index + 1}`,
    ),
  );
  return server;
};

const statusText = () => document.querySelector(".sync-status")?.textContent ?? undefined;
const detailsText = () => document.querySelector(".sync-details")?.textContent ?? "";

/** Has the server go away, for the sync status to be there, and opens its details. */
const openDetailsOffline = async (server: FakeKushiServer, device: Device) => {
  server.setOffline(true);
  window.dispatchEvent(new Event("offline"));
  // A folder on the computer learns of it as it syncs.
  await writeAt(device.folder, "離線時.md", "");
  lookNow();
  await expect.poll(statusText, SYNCED).toMatch(/^離線/);
  await userEvent.click(page.getByRole("button", { name: /^離線/ }));
};
const editor = () =>
  document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor on screen");

const typeAtStart = async (text: string) => {
  await expect.poll(() => document.querySelector(".kushi-line")?.textContent).toBeTruthy();
  await userEvent.click(editor());
  await userEvent.keyboard(`{ControlOrMeta>}{Home}{/ControlOrMeta}${text}`);
};

const EVERY_FILE = [
  ".kushi/local/binding.json",
  ".kushi/local/hashes.json",
  ".kushi/local/state.json",
  "a.md",
  "圖/p.png",
  "日記/散步.md",
];

describe("同步到電腦上的目錄", () => {
  test("an empty folder gets every file of the vault, attachments too, and is bound to it", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);

    await syncToFolder();

    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
    expect(await textAt(device.folder, "日記/散步.md")).toBe("# 散步\n");
    expect(await bytesAt(device.folder, "圖/p.png")).toEqual(PICTURE);
    const binding = parseLocalBinding(
      JSON.parse(await textAt(device.folder, ".kushi/local/binding.json")),
    );
    expect(binding).toEqual({ server: server.origin, vault: "vault-1" });
    await expect
      .poll(async () =>
        Object.keys(
          parseLocalSyncState(JSON.parse(await textAt(device.folder, ".kushi/local/state.json")))
            ?.base.files ?? {},
        ).toSorted(),
      )
      .toEqual(["a.md", "圖/p.png", "日記/散步.md"]);
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("the sync status says which folder on the computer, and that it syncs only while Kushi is open", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await openDetailsOffline(server, device);

    await expect.poll(detailsText).toContain("電腦上的目錄「日記本」");
    expect(detailsText()).toContain("Kushi 關著時不同步，下次打開時會補上。");
  });

  test("the vault list says which folder the vault syncs to, and when it last synced", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await chooseInVaultMenu("切換筆記庫…");

    await expect
      .element(page.getByRole("button", { name: "日記本" }))
      .toHaveAccessibleDescription("同步到電腦上的「日記本」目錄 · 剛剛同步");
    // Opened from the list, it is read and written in the folder again.
    await userEvent.click(page.getByRole("button", { name: "日記本" }));
    await expect.poll(syncState, SYNCED).toBe("Synced");
    await openDetailsOffline(server, device);
    await expect.poll(detailsText).toContain("電腦上的目錄「日記本」");
  });

  test("a note changed in Kushi goes to the folder and to the server", async () => {
    const server = newServer();
    const device = await newDevice();
    const { clock } = await signIn(server, device);
    await syncToFolderAndSettle();

    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");
    clock.advance(1000);

    await expect.poll(() => textAt(device.folder, "a.md"), SYNCED).toBe("# 新甲\n");
    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 新甲\n");
  });

  test("a note is published with what was just typed in it, and the folder gets its properties", async () => {
    const server = newServer({
      日記本: {
        files: {
          "a.md": "# 甲\n",
          ".kushi/settings.json": writeSettingsFile({ ...emptySettingsFile, publishing: SET_UP }),
        },
      },
    });
    const publishing = fakePublishing(gitBlobOf, { repo: REPO });
    server.givePublishing(publishing);
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");

    await runInPalette("發布…");
    await publishScreen().getByLabelText("英文名稱").fill("first");
    await publishScreen().getByRole("button", { name: "發布", exact: true }).click();

    await expect.element(page.getByRole("button", { name: "已發布" })).toBeInTheDocument();
    expect([...publishing.repo().values()]).toEqual([expect.stringContaining("title: 新甲\n")]);
    await expect
      .poll(() => textAt(device.folder, "a.md"), SYNCED)
      .toContain("published_to: src/posts/");
  });

  test("an image just put in the folder gets to the server first, and one kept from it is told of", async () => {
    const server = newServer({
      日記本: {
        files: {
          "a.md": "![[新.png]]\n",
          ".kushi/settings.json": writeSettingsFile({ ...emptySettingsFile, publishing: SET_UP }),
          ".kushi/ignore": "祕密/\n",
        },
      },
    });
    const publishing = fakePublishing(gitBlobOf, { repo: REPO });
    server.givePublishing(publishing);
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await writeAt(device.folder, "祕密/新.png", "圖");
    lookNow();
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    const publish = async () => {
      await runInPalette("發布…");
      await publishScreen().getByLabelText("英文名稱").fill("first");
      await says(publishScreen(), "1 張圖片會一起放上去。");
      await publishScreen().getByRole("button", { name: "發布", exact: true }).click();
    };
    await publish();
    await says(page.getByRole("status", { name: "通知" }), "Kushi 伺服器上少了這篇筆記的圖片");
    expect(publishing.repo().size).toBe(0);

    await writeAt(device.folder, "新.png", "圖");
    lookNow();
    await expect.poll(() => textOn(server, "新.png"), SYNCED).toBe("圖");
    await publish();
    await expect.element(page.getByRole("button", { name: "已發布" })).toBeInTheDocument();
    expect(publishing.repo().size).toBe(2);
  });

  test("the top bar shows nothing as a synced folder opens nor as a note is saved, and 同步中 once a save took 2 seconds", async () => {
    const server = newServer();
    const device = await newDevice();
    let held: Promise<void> | undefined;
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        write: async (...args) => {
          await held;
          return inner.write(...args);
        },
      };
    };
    await signIn(server, device, { openVault: holding });
    await syncToFolderAndSettle();
    const { clock } = await comeBack(server, device, "/", holding);
    expect(statusText()).toBeUndefined();
    await expect.poll(syncState, SYNCED).toBe("Synced");
    expect(statusText()).toBeUndefined();

    const { promise, resolve: letThrough } = Promise.withResolvers<void>();
    held = promise;
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");
    clock.advance(1000);
    await expect.poll(syncState, SYNCED).toBe("Syncing");
    expect(statusText()).toBeUndefined();
    clock.advance(2000);
    await expect.poll(statusText).toBe("同步中");

    letThrough();
    await expect.poll(statusText, SYNCED).toBeUndefined();
    expect(await textOn(server, "a.md")).toBe("# 新甲\n");
  });

  test("a change another device makes on the server comes into the folder", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await writeOnServer(server, "日記/散步.md", "# 散步\n手機上寫的\n");
    await writeOnServer(server, "手機.md", "# 手機\n");

    await expect
      .poll(() => textIfThere(device.folder, "日記/散步.md"), SYNCED)
      .toBe("# 散步\n手機上寫的\n");
    await expect.poll(() => textIfThere(device.folder, "手機.md"), SYNCED).toBe("# 手機\n");
    await expect.element(page.getByRole("treeitem", { name: "手機" })).toBeVisible();
  });

  test("opened again after the server changed meanwhile, the folder catches up", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    unmountApps();

    await writeOnServer(server, "a.md", "# 甲\n關著時改的\n");
    await comeBack(server, device);

    await expect.poll(() => textIfThere(device.folder, "a.md"), SYNCED).toBe("# 甲\n關著時改的\n");
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("opened again, it shows its files and the note at once while the server has not answered", async () => {
    const server = fakeKushiServer({ vaults: diary() });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    server.expireAccessTokens();
    server.holdAnswers();
    const firstLine = () => document.querySelector(".kushi-line")?.textContent;

    await comeBack(server, device, "/n/a.md");
    await expect.element(page.getByRole("treeitem", { name: "a", exact: true })).toBeVisible();
    await expect.poll(firstLine, SYNCED).toBe("# 甲");

    server.revokeAll();
    server.answerAgain();
    await expect.poll(syncState, SYNCED).toBe("Refused");
    expect(firstLine()).toBe("# 甲");
  });

  test("while the download goes on, the top bar says how far, and a note not down yet opens from the server", async () => {
    const server = newServer();
    const device = await newDevice();
    // The picture comes down only once the test lets it.
    let letThrough: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        read: async (path) => {
          if (path === "圖/p.png") await held;
          return inner.read(path);
        },
      };
    };
    await signIn(server, device, { openVault: holding });

    await syncToFolder();

    await expect.poll(statusText, SYNCED).toMatch(/^下載中 \d+%$/);
    await userEvent.click(page.getByRole("treeitem", { name: "日記" }));
    await userEvent.click(page.getByRole("treeitem", { name: "散步" }));
    await expect.poll(() => document.querySelector(".kushi-line")?.textContent).toBe("# 散步");
    expect(await filesIn(device.folder)).not.toContain("日記/散步.md");
    letThrough();
    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("while the download goes on, no image is downloaded for its thumbnail, which comes once it is in the folder", async () => {
    storeSidebarView("日記本", "notes");
    const server = newServer({
      日記本: {
        files: { "a.md": "走道。\n![[p.png]]\n", "圖/p.png": solidPng(9, 9, [200, 0, 0]) },
      },
    });
    const device = await newDevice();
    const read: string[] = [];
    // The picture comes down only once the test lets it.
    const held = Promise.withResolvers<void>();
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        read: async (path) => {
          read.push(path);
          if (path === "圖/p.png") await held.promise;
          return inner.read(path);
        },
      };
    };
    await signIn(server, device, { openVault: holding });
    await switchFrom(syncToFolder);
    await expect.poll(statusText, SYNCED).toMatch(/^下載中 \d+%$/);
    await expect.poll(() => previewsShown()["a"], SYNCED).toBe("走道。");
    expect(thumbnailsShown()["a"]).toBeUndefined();

    held.resolve();

    await expect.poll(() => thumbnailsShown()["a"], SYNCED).toBeDefined();
    expect(read.filter((path) => path === "圖/p.png")).toHaveLength(1);
  });

  test("while the download goes on, a note from the server written over the limit says so", async () => {
    // A note of 30 bytes at most, so a few characters go over.
    const server = newServer(diary(), {
      limits: { attachment: 1_000, note: 30, unhashedUpload: 1_000 },
    });
    const device = await newDevice();
    // The picture comes down only once the test lets it: till then the note is one read from the server.
    let letThrough: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        read: async (path) => {
          if (path === "圖/p.png") await held;
          return inner.read(path);
        },
      };
    };
    const { clock } = await signIn(server, device, { openVault: holding });
    await syncToFolder();
    await expect.poll(statusText, SYNCED).toMatch(/^下載中 \d+%$/);
    await userEvent.click(page.getByRole("treeitem", { name: "日記" }));
    await userEvent.click(page.getByRole("treeitem", { name: "散步" }));

    // Each character is 3 bytes of UTF-8: eleven take the note past 30.
    await typeAtStart("一二三四五六七八九十百");
    clock.advance(1000);

    await expect
      .poll(() => document.querySelector(".notice")?.textContent)
      .toBe("「散步」超過 30 B 的上限，沒有存進去。刪掉一些內容就會再存。");
    letThrough();
  });

  test("a download cut short goes on the next time Kushi opens", async () => {
    const server = newServer();
    const device = await newDevice();
    // The picture's download never ends until the app closes, cutting it off.
    let close: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    const cutShort: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        read: async (path) => {
          if (path !== "圖/p.png") return inner.read(path);
          await closed;
          return err(new ServerUnreachable("the app closed"));
        },
      };
    };
    await signIn(server, device, { openVault: cutShort });
    await syncToFolder();
    await expect.poll(() => textIfThere(device.folder, "a.md"), SYNCED).toBe("# 甲\n");
    unmountApps();
    close();

    await comeBack(server, device);

    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
  });

  test("a folder synced to the vault before is taken as it is, its files kept", async () => {
    const server = newServer();
    const device = await newDevice();
    // As an earlier sync left it, on another browser say, and one note changed since.
    await writeAt(
      device.folder,
      ".kushi/local/binding.json",
      localStateText({ server: server.origin, vault: "vault-1" }),
    );
    await writeAt(device.folder, "a.md", "# 甲\n同步後改的\n");
    await writeAt(device.folder, "日記/散步.md", "# 散步\n");
    await writeAt(
      device.folder,
      ".kushi/local/state.json",
      localStateText({
        cursor: undefined,
        base: {
          files: {
            "a.md": sha256Hex(encodeUtf8("# 甲\n")),
            "日記/散步.md": sha256Hex(encodeUtf8("# 散步\n")),
          },
          folders: ["日記"],
        },
        skipped: [],
        reports: NO_REPORT_STATE,
        unsentConflictCopies: {},
        modifiedAt: {},
        titles: undefined,
      }),
    );
    await signIn(server, device);

    await syncToFolder();

    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 甲\n同步後改的\n");
    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
  });

  test("a note another program changes in the folder goes to the server while Kushi is open", async () => {
    const server = newServer();
    const device = await newDevice();
    const arrived = Promise.withResolvers<void>();
    // A look may come before the second file is written: what has arrived counts, not that something was sent.
    const checkArrived = async () => {
      const walk = await textOn(server, "日記/散步.md");
      const added = await textOn(server, "Obsidian.md");
      if (walk === "# 散步\n在 Obsidian 寫的\n" && added === "# 新的\n") arrived.resolve();
    };
    const telling: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        write: async (path, ...rest) => {
          const written = await inner.write(path, ...rest);
          await checkArrived();
          return written;
        },
        create: async (path, ...rest) => {
          const made = await inner.create(path, ...rest);
          await checkArrived();
          return made;
        },
      };
    };
    // The clock a look is timed by stands still, so the next always comes 100 ms later.
    vi.useFakeTimers({ toFake: ["performance"] });
    await signIn(server, device, { openVault: telling, lookEvery: 100 });
    await syncToFolderAndSettle();

    // As Obsidian would: straight into the folder, Kushi not told.
    await writeAt(device.folder, "日記/散步.md", "# 散步\n在 Obsidian 寫的\n");
    await writeAt(device.folder, "Obsidian.md", "# 新的\n");

    await arrived.promise;
    await expect.poll(syncState, SYNCED).toBe("Synced");
    await expect.element(page.getByRole("treeitem", { name: "Obsidian" })).toBeVisible();
  });

  test("many files put in the folder after the first sync, the top bar says how far they have gone", async () => {
    const server = newServer();
    const device = await newDevice();
    // The last file by path (匯入/9.md, after 匯入/20.md) goes up only once the test lets it.
    const reached = Promise.withResolvers<void>();
    const held = Promise.withResolvers<void>();
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        create: async (path, content) => {
          if (path === "匯入/9.md") {
            reached.resolve();
            await held.promise;
          }
          return inner.create(path, content);
        },
      };
    };
    const { clock } = await signIn(server, device, { openVault: holding });
    await syncToFolderAndSettle();

    for (let n = 1; n <= 20; n += 1) await writeAt(device.folder, `匯入/${n}.md`, `# ${n}\n`);
    lookNow();

    await reached.promise;
    try {
      // Shown once it has gone on for 2 seconds of the test's clock.
      await expect
        .poll(() => {
          clock.advance(2000);
          return statusText();
        }, SYNCED)
        .toBe("同步中 95%");
      await userEvent.click(page.getByRole("button", { name: /^同步中/ }));
      await expect.poll(detailsText).toContain("已傳 19 / 20 個檔案");
    } finally {
      // Still held, the sync would keep the lock that cleaning up waits for.
      held.resolve();
    }
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("coming back to Kushi sends a change made in the folder at once, without waiting for the next look", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolder();
    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
    await expect.poll(syncState, SYNCED).toBe("Synced");

    await writeAt(device.folder, "a.md", "# 甲\n在 Obsidian 寫的\n");
    lookNow();

    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 甲\n在 Obsidian 寫的\n");
  });

  test("a note renamed in the folder by another program is one move on the server", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolder();
    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
    await expect.poll(syncState, SYNCED).toBe("Synced");
    const before = await cursorOn(server);

    await writeAt(device.folder, "甲.md", "# 甲\n");
    await removeAt(device.folder, "a.md");
    lookNow();

    await expect.poll(() => pathsOn(server), SYNCED).toContain("甲.md");
    expect(await pathsOn(server)).not.toContain("a.md");
    expect(await changesOn(server, before)).toEqual(["moveFile a.md→甲.md"]);
  });

  test("a note changed in the folder while Kushi has changes not saved yet keeps both, the copy on the server too, logged as one", async () => {
    const server = newServer();
    const device = await newDevice();
    const { clock } = await signIn(server, device);
    await syncToFolderAndSettle();
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");

    await writeAt(device.folder, "a.md", "# 甲\n在 Obsidian 寫的\n");
    clock.advance(1000);

    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 甲\n在 Obsidian 寫的\n");
    await expect
      .poll(async () => (await pathsOn(server)).filter((path) => path.includes("衝突")), SYNCED)
      .toHaveLength(1);
    const copy = (await pathsOn(server)).find((path) => path.includes("衝突")) ?? "";
    expect(await textOn(server, copy)).toBe("# 新甲\n");
    const problems = await server.vault("日記本").activity({ problems: true });
    expect(
      problems._tag === "Ok" ? problems.value.entries.map((entry) => entry.event) : [],
    ).toEqual([{ type: "conflictCopy", path: copy, from: "a.md" }]);
  });

  test("a note deleted in Kushi goes into the folder's .trash/, and into the server's trash", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await userEvent.click(page.getByRole("treeitem", { name: "日記", exact: true }));
    await userEvent.click(page.getByRole("treeitem", { name: "散步" }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/ }));
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));

    await expect.poll(() => textIfThere(device.folder, ".trash/日記/散步.md")).toBe("# 散步\n");
    expect(await textIfThere(device.folder, "日記/散步.md")).toBeUndefined();
    const trashed = async () => {
      const trash = await server.vault("日記本").trash();
      return trash._tag === "Ok" ? trash.value.map((file) => file.path) : [];
    };
    await expect.poll(trashed, SYNCED).toEqual(["日記/散步.md"]);
    await expect.poll(syncState, SYNCED).toBe("Synced");
    expect((await pathsOn(server)).filter((path) => path.startsWith(".trash"))).toEqual([]);
  });

  test("a browser without a directory picker does not offer it", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device, { picker: { showDirectoryPicker: undefined } });

    await openOfflineAccess();

    await expect.element(page.getByRole("radio", { name: /^只存看過的筆記/ })).toBeVisible();
    expect(document.body.textContent).not.toContain(SYNC_TO_FOLDER);
  });
});

/** What the dialog open now says. */
const stopSyncText = () => document.querySelector("dialog[open]")?.textContent ?? "";

/** Whether the folder still has `.kushi/local/`, where the binding and the sync state are. */
const hasLocalState = async (root: FileSystemDirectoryHandle) =>
  (await filesIn(root)).some((path) => path.startsWith(".kushi/local/"));

describe("同步到電腦上的目錄，需要重新許可", () => {
  test("waiting for permission, the vault opens from the server and takes changes; once allowed, they reach the folder", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    // Chrome restarted: the folder needs permission again.
    device.permission.state = "prompt";

    const { clock } = await comeBack(server, device);

    await expect.poll(statusText, SYNCED).toBe("同步暫停：需要許可");
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");
    clock.advance(1000);
    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 新甲\n");
    expect(await textAt(device.folder, "a.md")).toBe("# 甲\n");

    await userEvent.click(page.getByRole("button", { name: "同步暫停：需要許可" }));
    await expect
      .poll(detailsText)
      .toContain("要繼續同步「日記本」，需要瀏覽器的許可。在許可之前，修改會先存在 Kushi 裡。");
    await userEvent.click(page.getByRole("button", { name: "繼續使用「日記本」" }));

    await expect.poll(() => textAt(device.folder, "a.md"), SYNCED).toBe("# 新甲\n");
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("waiting for permission, a note deleted goes into the server's trash, in its words; once allowed, it leaves the folder", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    device.permission.state = "prompt";
    await comeBack(server, device);
    await expect.poll(statusText, SYNCED).toBe("同步暫停：需要許可");

    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }), {
      button: "right",
    });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除/ }));
    const dialog = page.getByRole("dialog", { name: "刪除「a」？" });
    await expect.element(dialog).toHaveAccessibleDescription("會移到垃圾桶，30 天內可以還原。");
    await userEvent.click(dialog.getByRole("button", { name: "刪除" }));

    await expect.poll(() => textOn(server, "a.md")).toBeUndefined();
    const trash = await server.vault("日記本").trash();
    expect(trash._tag === "Ok" ? trash.value.map((file) => file.path) : trash).toEqual(["a.md"]);
    expect(await textAt(device.folder, "a.md")).toBe("# 甲\n");

    await userEvent.click(page.getByRole("button", { name: "同步暫停：需要許可" }));
    await userEvent.click(page.getByRole("button", { name: "繼續使用「日記本」" }));
    await expect.poll(() => textIfThere(device.folder, "a.md"), SYNCED).toBeUndefined();
    expect(await textIfThere(device.folder, ".trash/a.md")).toBeUndefined();
  });
});

describe("停止同步電腦上的目錄", () => {
  test("stopping deletes .kushi/local/, keeps the files, and the vault keeps what was chosen", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await openOfflineAccess();
    await userEvent.click(page.getByRole("radio", { name: /^只存看過的筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "套用" }));
    await expect.poll(stopSyncText).toContain("停止同步電腦上的「日記本」目錄？");
    expect(stopSyncText()).toContain(
      "目錄裡的檔案留在這台電腦上，不再跟伺服器連動。伺服器上的「日記本」不受影響，這台裝置之後改成「只存看過的筆記」。",
    );
    await stopSyncAndSettle();

    expect(await hasLocalState(device.folder)).toBe(false);
    expect(await filesIn(device.folder)).toEqual(["a.md", "圖/p.png", "日記/散步.md"]);
    await openDetailsOffline(server, device);
    await expect.poll(detailsText).toContain("伺服器");
    expect(detailsText()).not.toContain("電腦上的目錄");
    await userEvent.keyboard("{Escape}");
    await openOfflineAccess();
    await expect.element(page.getByRole("radio", { name: /^只存看過的筆記/ })).toBeChecked();
  });

  test("offline with changes not sent yet, the confirmation warns they stay only in the folder", async () => {
    const server = newServer();
    const device = await newDevice();
    const { clock } = await signIn(server, device);
    await syncToFolderAndSettle();
    server.setOffline(true);
    await userEvent.click(page.getByRole("treeitem", { name: "a", exact: true }));
    await typeAtStart("新");
    clock.advance(1000);
    await expect.poll(statusText, SYNCED).toBe("離線 · 1 筆待送");
    // Typing hid the top bar; moving the mouse brings it back.
    await mouse.move(300, 300);
    await mouse.move(310, 310);

    await openOfflineAccess();
    await userEvent.click(page.getByRole("radio", { name: /^在這個瀏覽器存下全部筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "套用" }));

    await expect
      .poll(stopSyncText)
      .toContain(
        "離線中，有 1 篇筆記的修改還沒送到伺服器。現在停止，這些修改只留在電腦上的目錄裡。",
      );
    await userEvent.click(page.getByRole("button", { name: "仍然停止同步" }));
    await expect.poll(() => hasLocalState(device.folder), SYNCED).toBe(false);
    expect(await textAt(device.folder, "a.md")).toBe("# 新甲\n");
  });
});

/** 切換筆記庫…, then 離線存取… on the vault's row in the list. */
const offlineAccessFromList = async () => {
  await chooseInVaultMenu("切換筆記庫…");
  await expect.element(page.getByRole("button", { name: "日記本" })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "更多" }));
  await userEvent.click(page.getByRole("menuitem", { name: "離線存取…" }));
};

test("kept in a folder from now on, a canvas in two panes is in each where it had it", async () => {
  const canvas = JSON.stringify({
    nodes: [{ id: "茶", type: "text", text: "茶", x: 0, y: 0, width: 160, height: 100 }],
  });
  const server = newServer({ 日記本: { files: { "板.canvas": canvas } } });
  const device = await newDevice();
  await signIn(server, device);
  await expect.poll(syncState).toBe("Synced");
  await userEvent.click(treeRow("板.canvas"));
  await expect.poll(canvasPanes).toBe(1);
  await clickBeside(treeRow("板.canvas"));
  await expect.poll(canvasPanes).toBe(2);
  await settled();
  const views = () =>
    panes().map((pane) => {
      const { x, y } = inPane(pane, canvasSnapshot).view;
      return [Math.round(x), Math.round(y)];
    });
  const before = views();
  const right = panes()[1]?.querySelector(".canvas-pane") ?? panic("no canvas there");
  right.dispatchEvent(new WheelEvent("wheel", { deltaX: 70, bubbles: true, cancelable: true }));
  await expect.poll(views).not.toEqual(before);
  await settled();
  const moved = views();
  expect(moved[0]).toEqual(before[0]);
  await syncToFolderAndSettle();
  await expect.poll(canvasPanes).toBe(2);
  await settled();
  expect(views()).toEqual(moved);
});

/** How many canvases (白板) are on screen. */
const canvasPanes = () => document.querySelectorAll(".pane .canvas-pane").length;

describe("the vault deleted from the server, with a folder on the computer", () => {
  const goneTitle = () => page.getByRole("heading", { name: "「日記本」已經被刪除" });

  test("no longer syncs, every file staying; restored, it syncs again only once the folder is picked again", async () => {
    const server = newServer();
    const device = await newDevice("測試");
    await signIn(server, device);
    await syncToFolderAndSettle();
    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);

    server.deleteVault("日記本");
    await writeAt(device.folder, "a.md", "# 甲\n改了\n");
    lookNow();
    await expect.element(goneTitle()).toBeVisible();
    await expect
      .element(page.getByText("電腦上的「測試」目錄和裡面的檔案都留著，只是不再同步。"))
      .toBeVisible();
    expect(await filesIn(device.folder)).toEqual(EVERY_FILE);

    await userEvent.click(page.getByRole("button", { name: "還原筆記庫" }));
    await expect.poll(syncState, SYNCED).toBe("Synced");
    await writeOnServer(server, "b.md", "# 乙\n");
    await expect.element(treeRow("b")).toBeVisible();
    lookNow();
    expect(await filesIn(device.folder)).toEqual(EVERY_FILE);
    expect(await textAt(device.folder, "a.md")).toBe("# 甲\n改了\n");
    expect(await textOn(server, "a.md")).toBe("# 甲\n");

    // The same folder goes on from where it was: what was changed there since is sent.
    await syncToFolderAndSettle();
    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("# 甲\n改了\n");
    await expect.poll(() => textIfThere(device.folder, "b.md"), SYNCED).toBe("# 乙\n");
  });

  test("deleted from the list here, the dialog says the folder stays, and the files do", async () => {
    const server = newServer();
    const device = await newDevice("測試");
    await signIn(server, device);
    await syncToFolderAndSettle();
    await chooseInVaultMenu("切換筆記庫…");
    await userEvent.click(page.getByRole("button", { name: "更多" }));
    await userEvent.click(page.getByRole("menuitem", { name: "刪除筆記庫…" }));
    await expect.poll(dialogText).toContain("電腦上的「測試」目錄和裡面的檔案會留著，只停止同步。");
    await userEvent.fill(page.getByRole("dialog").getByRole("textbox"), "日記本");
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除筆記庫" }));
    await expect.element(page.getByText("已刪除「日記本」，30 天內可以還原。")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.element(page.getByText("只存看過的筆記")).toBeVisible();
    expect(await filesIn(device.folder)).toEqual(EVERY_FILE);
  });
});

describe("離線存取… from the vault list", () => {
  test("offers 同步到電腦上的目錄, and choosing it syncs the vault to the folder picked", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await expect.poll(syncState).toBe("Synced");

    await offlineAccessFromList();
    await userEvent.click(page.getByRole("radio", { name: new RegExp(`^${SYNC_TO_FOLDER}`) }));
    await userEvent.click(page.getByRole("button", { name: "選擇目錄…" }));

    await expect.poll(() => filesIn(device.folder), SYNCED).toEqual(EVERY_FILE);
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("a vault synced to a folder has that choice checked, and 套用 on it changes nothing", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await offlineAccessFromList();

    await expect
      .element(page.getByRole("radio", { name: new RegExp(`^${SYNC_TO_FOLDER}`) }))
      .toBeChecked();
    await userEvent.click(page.getByRole("button", { name: "套用" }));
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "日記本" }))
      .toHaveAccessibleDescription(/^同步到電腦上的「日記本」目錄/);
    expect(await hasLocalState(device.folder)).toBe(true);
  });

  test("leaving a folder asks to stop syncing first, then deletes .kushi/local/", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await offlineAccessFromList();
    await userEvent.click(page.getByRole("radio", { name: /^只存看過的筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "套用" }));

    await expect.poll(stopSyncText).toContain("停止同步電腦上的「日記本」目錄？");
    await stopSyncAndSettle();

    expect(await hasLocalState(device.folder)).toBe(false);
    expect(await filesIn(device.folder)).toEqual(["a.md", "圖/p.png", "日記/散步.md"]);
    await openOfflineAccess();
    await expect.element(page.getByRole("radio", { name: /^只存看過的筆記/ })).toBeChecked();
  });

  test("leaving a folder and cancelling the confirmation keeps it syncing", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();

    await offlineAccessFromList();
    await userEvent.click(page.getByRole("radio", { name: /^只存看過的筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "套用" }));
    await expect.poll(stopSyncText).toContain("停止同步電腦上的「日記本」目錄？");
    await userEvent.click(page.getByRole("button", { name: "取消" }));

    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(await hasLocalState(device.folder)).toBe(true);
    await openOfflineAccess();
    await expect
      .element(page.getByRole("radio", { name: new RegExp(`^${SYNC_TO_FOLDER}`) }))
      .toBeChecked();
  });
});

describe("renaming and moving, with a folder on the computer", () => {
  /** A vault with a note that links to another in a folder, and a note to change. */
  const linked = (): Readonly<Record<string, MemoryServerSeed>> => ({
    日記本: {
      files: {
        "a.md": "見 [[散步]]\n",
        "日記/散步.md": "# 散步\n",
        "封存/舊.md": "# 舊\n",
        "雜記.md": "# 雜記\n",
      },
    },
  });

  /** Every move the app sends the server: from, to, and what it asks done with links. */
  const recordingMoves = (server: FakeKushiServer) => {
    const moves: [string, string, string][] = [];
    const openVault: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        move: async (from, to, options) => {
          moves.push([from, to, options.links]);
          return inner.move(from, to, options);
        },
      };
    };
    return { moves, openVault };
  };

  const filesOn = async (server: FakeKushiServer) => {
    const listing = await server.vault("日記本").list();
    if (listing._tag === "Err") return panic("list failed");
    return listing.value.entries
      .filter((entry) => entry.kind === "file")
      .map((entry) => entry.path)
      .toSorted();
  };

  const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
  const noticeText = () =>
    Array.from(document.querySelectorAll(".notice"), (notice) => notice.textContent).join("");

  /** Synced to the folder, the note linking to the other open. */
  const syncedToFolder = async () => {
    const server = newServer(linked());
    const device = await newDevice();
    const { moves, openVault } = recordingMoves(server);
    const { clock } = await signIn(server, device, { openVault });
    await syncToFolderAndSettle();
    return { server, device, moves, clock };
  };

  /** Synced to the folder, then offline: a change made in Kushi cannot be sent. */
  const syncedThenOffline = async () => {
    const synced = await syncedToFolder();
    synced.server.setOffline(true);
    await userEvent.click(row("雜記"));
    await typeAtStart("新");
    synced.clock.advance(1000);
    await expect.poll(statusText, SYNCED).toMatch(/^離線/);
    return synced;
  };

  const comeOnline = (server: FakeKushiServer) => {
    server.setOffline(false);
    window.dispatchEvent(new Event("online"));
  };

  /** Opens the menu of the row `name`: 改名 and 搬移到… are off, for `why`. */
  const expectRenamingOff = async (name: string | RegExp, why: string) => {
    // Forced: Playwright takes an attachment's aria-disabled row for not clickable.
    await userEvent.click(page.getByRole("treeitem", { name }), { button: "right", force: true });
    for (const item of [/改名/, /搬移到/]) {
      const off = page.getByRole("menuitem", { name: item });
      await expect.element(off).toHaveAttribute("aria-disabled", "true");
      await expect.element(off).toHaveAccessibleDescription(why);
    }
    await userEvent.keyboard("{Escape}");
  };

  test("a note renamed is renamed by the server, links and all, and the folder follows", async () => {
    const { server, device, moves, clock } = await syncedToFolder();
    // Open, with a change not written yet: it goes first.
    await userEvent.click(row("a"));
    await typeAtStart("去");

    await userEvent.click(row("日記"));
    await userEvent.click(row("散步"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    await userEvent.keyboard("走路{Enter}");

    await expect.poll(noticeText, SYNCED).toContain("更新了 1 篇筆記的連結。");
    expect(moves).toEqual([["日記/散步.md", "日記/走路.md", "rewrite"]]);
    const files = ["a.md", "封存/舊.md", "日記/走路.md", "雜記.md"];
    expect(await filesOn(server)).toEqual(files);
    expect((await filesIn(device.folder)).filter((path) => !path.startsWith("."))).toEqual(files);
    expect(await textAt(device.folder, "a.md")).toBe("去見 [[走路]]\n");

    // The note open meanwhile goes on, with no conflict.
    await typeAtStart("再");
    clock.advance(1000);
    await expect.poll(() => textOn(server, "a.md"), SYNCED).toBe("再去見 [[走路]]\n");
    expect(await filesOn(server)).toEqual(files);
  });

  test("a rename undone, from its notice or the activity log, is undone by the server, and the folder follows", async () => {
    const { server, device, moves } = await syncedToFolder();
    await userEvent.click(row("日記"));
    await userEvent.click(row("散步"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    await userEvent.keyboard("走路{Enter}");
    await expect.poll(noticeText, SYNCED).toContain("已改名為「走路」。");
    await userEvent.click(page.getByRole("status").getByRole("button", { name: "復原" }));
    await expect.poll(noticeText, SYNCED).toContain("已改回「散步」。");
    expect(moves.at(-1)).toEqual(["日記/走路.md", "日記/散步.md", "rewrite"]);
    expect(await textOn(server, "a.md")).toBe("見 [[散步]]\n");
    expect(await textAt(device.folder, "a.md")).toBe("見 [[散步]]\n");

    // The rename back is the newest entry: undone in turn, the note is 走路 again.
    await chooseInVaultMenu("活動紀錄");
    await userEvent.click(page.getByRole("main").getByRole("button", { name: "復原" }).first());
    await expect.poll(noticeText, SYNCED).toContain("已改回「走路」。");
    expect(await textOn(server, "a.md")).toBe("見 [[走路]]\n");
    expect(await textAt(device.folder, "a.md")).toBe("見 [[走路]]\n");
  });

  test("the note open moved with its folder, it goes on at its new path", async () => {
    const { server, device, moves, clock } = await syncedToFolder();
    await userEvent.click(row("日記"));
    await userEvent.click(row("散步"));
    await typeAtStart("新");

    await userEvent.click(row("日記"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
    await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("封存{Enter}");

    await expect.poll(noticeText, SYNCED).toContain("已搬移到「封存」。");
    expect(moves).toEqual([["日記", "封存/日記", "rewrite"]]);
    await expect.element(row("散步")).toBeVisible();
    await typeAtStart("更");
    clock.advance(1000);
    await expect.poll(() => textOn(server, "封存/日記/散步.md"), SYNCED).toBe("# 更新散步\n");
    const files = ["a.md", "封存/日記/散步.md", "封存/舊.md", "雜記.md"];
    expect(await filesOn(server)).toEqual(files);
    expect((await filesIn(device.folder)).filter((path) => !path.startsWith("."))).toEqual(files);
    expect(noticeText()).not.toContain("已經不在原來的位置");
  });

  test("the server gone just before, nothing is renamed, and a notice says so", async () => {
    const { server, device } = await syncedToFolder();
    await userEvent.click(row("a"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    server.setOffline(true);
    await userEvent.keyboard("甲{Enter}");

    await expect.poll(noticeText, SYNCED).toContain("「a」沒有改名。");
    expect(await filesIn(device.folder)).toContain("a.md");
    expect(await filesOn(server)).toContain("a.md");
  });

  test("offline, renaming and moving are off everywhere, saying why", async () => {
    await syncedThenOffline();

    await expectRenamingOff("a", "離線時無法改名");
    await expectRenamingOff("日記", "離線時無法改名");
    await userEvent.click(row("日記"));
    await userEvent.keyboard("{F2}");
    await expect.poll(noticeText).toContain("離線時無法改名。");
    expect(page.getByRole("textbox", { name: "新的名稱" }).query()).toBeNull();
    const name = page.getByRole("textbox", { name: "筆記名稱" });
    await expect.element(name).toHaveAttribute("contenteditable", "false");
    await userEvent.click(page.getByRole("button", { name: "這篇筆記的選單" }));
    await expect
      .element(page.getByRole("menuitem", { name: "改名", exact: true }))
      .toHaveAccessibleDescription("離線時無法改名");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(page.getByRole("button", { name: /^離線/ }));
    await expect.poll(detailsText).toContain("恢復連線後自動送出。離線時無法改名。");
  });

  test("offline, a note and a folder are deleted all the same, on the server once back online", async () => {
    const { server, device } = await syncedThenOffline();
    const deleteRow = async (name: string) => {
      await userEvent.click(row(name), { button: "right" });
      await userEvent.click(page.getByRole("menuitem", { name: /刪除/ }));
      await userEvent.click(page.getByRole("dialog").getByRole("button", { name: /刪除/ }));
      await expect.element(row(name)).not.toBeInTheDocument();
    };

    await deleteRow("a");
    await deleteRow("日記");

    expect(await filesIn(device.folder)).toEqual(
      expect.arrayContaining([".trash/a.md", ".trash/日記/散步.md"]),
    );
    comeOnline(server);
    await expect.poll(() => filesOn(server), SYNCED).toEqual(["封存/舊.md", "雜記.md"]);
    const trash = await server.vault("日記本").trash();
    expect(trash._tag === "Ok" ? trash.value.map((file) => file.path).toSorted() : trash).toEqual([
      "a.md",
      "日記/散步.md",
    ]);
  });

  test("until the first sync is done, they are off, saying why", async () => {
    const server = newServer(linked());
    const device = await newDevice();
    const { promise: held, resolve: letThrough } = Promise.withResolvers<void>();
    await signIn(server, device, {
      openVault: (vault) => {
        const inner = server.openVault(vault);
        return {
          ...inner,
          read: async (path) => {
            if (path === "雜記.md") await held;
            return inner.read(path);
          },
        };
      },
    });
    await syncToFolder();
    await expect.poll(statusText, SYNCED).toMatch(/^下載中/);

    await expectRenamingOff("a", "同步完成前無法改名");
    await userEvent.click(row("日記"));
    await userEvent.keyboard("{F2}");
    await expect.poll(noticeText).toContain("同步完成前無法改名。");

    letThrough();
    await expect.poll(syncState, SYNCED).toBe("Synced");
    await userEvent.click(row("a"), { button: "right" });
    await expect
      .element(page.getByRole("menuitem", { name: /改名/ }))
      .not.toHaveAttribute("aria-disabled");
  });

  test("a note linking to it unsynced, it is not renamed, the notice naming that note", async () => {
    const server = newServer(linked(), {
      limits: { note: 100, attachment: 100, unhashedUpload: 100 },
    });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await writeAt(device.folder, "長.md", `見 [[a]]\n${"長".repeat(100)}`);
    lookNow();
    await expect.poll(statusText, SYNCED).toBe("已同步 · 1 個檔案沒同步");

    await userEvent.click(row("a"), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    await userEvent.keyboard("甲{Enter}");

    await expect
      .poll(noticeText, SYNCED)
      .toContain("「長」裡有要更新的連結，但還沒同步到伺服器，「a」沒有改名。");
    expect(await filesOn(server)).toContain("a.md");
  });

  test("an unsynced file, and a folder with one in it, cannot be renamed, saying why; others can", async () => {
    const server = newServer(linked(), {
      limits: { note: 1000, attachment: 5, unhashedUpload: 5 },
    });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await writeAt(device.folder, "日記/附件/錄影.mp4", "very large");
    lookNow();
    await expect.poll(statusText, SYNCED).toBe("已同步 · 1 個檔案沒同步");

    await expectRenamingOff("日記", "裡面有檔案沒同步，無法改名");
    await userEvent.click(row("日記"));
    await userEvent.keyboard("{F2}");
    await expect.poll(noticeText).toContain("裡面有檔案沒同步，無法改名。");
    await userEvent.click(row("附件"));
    await expectRenamingOff(/錄影/, "這個檔案沒同步，無法改名");
    await userEvent.click(row("a"), { button: "right" });
    await expect
      .element(page.getByRole("menuitem", { name: /改名/ }))
      .not.toHaveAttribute("aria-disabled");
  });
});

// Files that did not sync (#219) ----------------------------------------------

describe("deleting an image from a note, with a folder on the computer", () => {
  const IMAGE = solidPng(60, 40, [60, 90, 200]);
  const open = async () => {
    const server = newServer({
      日記本: { files: { "散步.md": "一\n![[海邊.png]]\n", "海邊.png": IMAGE } },
    });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await userEvent.click(page.getByRole("treeitem", { name: "散步", exact: true }));
    await expect.poll(() => document.querySelector(".kushi-figure img")).not.toBeNull();
    await userEvent.click(document.querySelector(".kushi-figure img") ?? panic("no image"), {
      button: "right",
    });
    await userEvent.click(page.getByRole("menuitem", { name: /^刪除圖片…/u }));
    return { server, device };
  };

  test("the file goes to the trash of both the folder and the server, and undone it is back in both", async () => {
    const { server, device } = await open();
    const confirm = page.getByRole("dialog").getByRole("button", { name: "刪除", exact: true });
    await expect.element(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await expect.element(page.getByText("已刪除「海邊.png」。")).toBeVisible();
    expect(await textAt(device.folder, "散步.md")).toBe("一\n");
    expect(await bytesAt(device.folder, ".trash/海邊.png")).toEqual(IMAGE);
    await expect.poll(() => textOn(server, "散步.md"), SYNCED).toBe("一\n");
    await expect.poll(() => pathsOn(server), SYNCED).not.toContain("海邊.png");

    await userEvent.click(page.getByRole("button", { name: "復原", exact: true }));
    await expect.element(page.getByText("已還原「海邊.png」。")).toBeVisible();
    expect(await bytesAt(device.folder, "海邊.png")).toEqual(IMAGE);
    await expect.poll(() => pathsOn(server), SYNCED).toContain("海邊.png");
    await expect.poll(() => textOn(server, "散步.md"), SYNCED).toBe("一\n![[海邊.png]]\n");
  });
});

describe("converting an image to WebP, with a folder on the computer", () => {
  const JPEG = photo(640, 480);
  const convertPhoto = async () => {
    // Forced: a file that is not a note is aria-disabled, which Playwright takes for not clickable.
    await userEvent.click(treeRow("海邊.jpg"), { button: "right", force: true });
    await userEvent.click(page.getByRole("menuitem", { name: /^轉成 WebP…/u }));
    const convert = page.getByRole("dialog").getByRole("button", { name: "轉成 WebP" });
    await expect.element(convert).toBeEnabled();
    await userEvent.click(convert);
  };

  test("the folder and the server get the WebP and the links to it, and the original goes to the trash of both", async () => {
    const server = newServer({
      日記本: { files: { "散步.md": "![[海邊.jpg|300]]\n", "海邊.jpg": JPEG } },
    });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await convertPhoto();
    await expect.element(page.getByText("已轉成「海邊.webp」。原本的圖片在垃圾桶。")).toBeVisible();
    expect(await textAt(device.folder, "散步.md")).toBe("![[海邊.webp|300]]\n");
    expect(isWebp(await bytesAt(device.folder, "海邊.webp"))).toBe(true);
    expect(await bytesAt(device.folder, ".trash/海邊.jpg")).toEqual(JPEG);
    await expect.poll(() => textOn(server, "散步.md"), SYNCED).toBe("![[海邊.webp|300]]\n");
    await expect.poll(() => pathsOn(server), SYNCED).not.toContain("海邊.jpg");
    expect(await pathsOn(server)).toContain("海邊.webp");
    const trash = await server.vault("日記本").trash();
    expect(trash._tag === "Ok" && trash.value.map(({ path }) => path)).toEqual(["海邊.jpg"]);
  });

  test("undone: the folder and the server have the original again and the links to it, the WebP in the trash of both", async () => {
    const server = newServer({
      日記本: { files: { "散步.md": "![[海邊.jpg|300]]\n", "海邊.jpg": JPEG } },
    });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    await convertPhoto();
    const undo = page.getByRole("button", { name: "復原", exact: true });
    await expect.element(undo).toBeVisible();
    await userEvent.click(undo);
    await expect.element(page.getByText("已還原「海邊.jpg」。WebP 在垃圾桶。")).toBeVisible();
    expect(await textAt(device.folder, "散步.md")).toBe("![[海邊.jpg|300]]\n");
    expect(await bytesAt(device.folder, "海邊.jpg")).toEqual(JPEG);
    expect(isWebp(await bytesAt(device.folder, ".trash/海邊.webp"))).toBe(true);
    // The original is there before the WebP goes.
    expect(await pathsOn(server)).toContain("海邊.jpg");
    await expect.poll(() => textOn(server, "散步.md"), SYNCED).toBe("![[海邊.jpg|300]]\n");
    await expect.poll(() => pathsOn(server), SYNCED).not.toContain("海邊.webp");
  });

  test("a link another device just added is rewritten too", async () => {
    const server = newServer({ 日記本: { files: { "散步.md": "一\n", "海邊.jpg": JPEG } } });
    const device = await newDevice();
    await signIn(server, device);
    await syncToFolderAndSettle();
    const phone = server.vault("日記本");
    const read = await phone.read(notePath("散步.md"));
    const { version } = read._tag === "Ok" ? read.value : panic("no note");
    await phone.write(notePath("散步.md"), encodeUtf8("![[海邊.jpg]]\n"), version);
    await convertPhoto();
    await expect.element(page.getByText("已轉成「海邊.webp」。原本的圖片在垃圾桶。")).toBeVisible();
    expect(await textOn(server, "散步.md")).toBe("![[海邊.webp]]\n");
    expect(await pathsOn(server)).toContain("海邊.webp");
  });

  test("the WebP not taken by the server: the original stays in the folder and there", async () => {
    const server = newServer({
      日記本: { files: { "散步.md": "![[海邊.jpg]]\n", "海邊.jpg": JPEG } },
    });
    const device = await newDevice();
    await signIn(server, device, {
      openVault: (vault) => {
        const inner = server.openVault(vault);
        return {
          ...inner,
          create: async (at, content) =>
            at === "海邊.webp" ? err(new ServerFailed(500)) : inner.create(at, content),
        };
      },
    });
    await syncToFolderAndSettle();
    await convertPhoto();
    await expect.element(page.getByText("還有東西沒送到伺服器", { exact: false })).toBeVisible();
    expect(await bytesAt(device.folder, "海邊.jpg")).toEqual(JPEG);
    expect(await pathsOn(server)).toContain("海邊.jpg");
  });
});

describe("a file in the folder that does not sync", () => {
  /** The server, refusing the file at `path` as `refusal` says while it says so. */
  const refusing =
    (
      server: FakeKushiServer,
      path: string,
      refusal: () => "tooLarge" | "failed" | undefined,
    ): OpenServerVault =>
    (vault) => {
      const inner = server.openVault(vault);
      const refused = () => {
        const kind = refusal();
        return kind === "tooLarge"
          ? err(new TooLarge(notePath(path), 100_000_000))
          : kind === "failed"
            ? err(new ServerFailed(500))
            : undefined;
      };
      return {
        ...inner,
        create: async (at, content) =>
          (at === path ? refused() : undefined) ?? inner.create(at, content),
        write: async (at, content, expected) =>
          (at === path ? refused() : undefined) ?? inner.write(at, content, expected),
      };
    };

  test("too large, it stays in the folder, the others sync, and the top bar says so until it goes", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device, {
      openVault: refusing(server, "附件/錄影.mp4", () => "tooLarge"),
    });
    await syncToFolderAndSettle();

    await writeAt(device.folder, "附件/錄影.mp4", "very large");
    await writeAt(device.folder, "b.md", "# 乙\n");
    lookNow();

    await expect.poll(statusText, SYNCED).toBe("已同步 · 1 個檔案沒同步");
    await expect.poll(() => textOn(server, "b.md"), SYNCED).toBe("# 乙\n");
    expect(await textOn(server, "附件/錄影.mp4")).toBeUndefined();
    await userEvent.click(page.getByRole("button", { name: "已同步 · 1 個檔案沒同步" }));
    expect(detailsText()).toContain("附件/錄影.mp4");

    await removeAt(await device.folder.getDirectoryHandle("附件"), "錄影.mp4");
    lookNow();

    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("too large, the file tree marks it and says why, until it syncs", async () => {
    const server = newServer();
    const device = await newDevice();
    let tooLarge = true;
    await signIn(server, device, {
      openVault: refusing(server, "附件/錄影.mp4", () => (tooLarge ? "tooLarge" : undefined)),
    });
    await syncToFolderAndSettle();

    await writeAt(device.folder, "附件/錄影.mp4", "very large");
    lookNow();
    await expect.poll(statusText, SYNCED).toBe("已同步 · 1 個檔案沒同步");
    await userEvent.click(page.getByRole("treeitem", { name: "附件" }));

    const mark = page.getByRole("treeitem", { name: /錄影/ }).getByRole("img", { name: "沒同步" });
    await expect.element(mark).toHaveAccessibleDescription(/^沒同步：.+，超過 100 MB 的上限$/);
    expect(page.getByRole("img", { name: "沒同步" }).all()).toHaveLength(1);

    tooLarge = false;
    await writeAt(device.folder, "附件/錄影.mp4", "smaller now");
    lookNow();

    await expect.poll(syncState, SYNCED).toBe("Synced");
    await expect.element(page.getByRole("img", { name: "沒同步" })).not.toBeInTheDocument();
  });

  test("too large, opened, the main area says it is only on this computer", async () => {
    const server = newServer();
    const device = await newDevice();
    await signIn(server, device, {
      openVault: refusing(server, "附件/錄影.mp4", () => "tooLarge"),
    });
    await syncToFolderAndSettle();

    await writeAt(device.folder, "附件/錄影.mp4", "very large");
    lookNow();
    await expect.poll(statusText, SYNCED).toBe("已同步 · 1 個檔案沒同步");
    await userEvent.click(page.getByRole("button", { name: "已同步 · 1 個檔案沒同步" }));
    await userEvent.click(page.getByRole("button", { name: "附件/錄影.mp4" }));

    const main = () => document.querySelector("main")?.textContent ?? "";
    await expect.poll(main).toContain("錄影.mp4");
    expect(main()).toContain(
      "，超過 100 MB 的上限，沒有同步到伺服器。只在這台電腦上的「日記本」目錄裡，別的裝置看不到。",
    );
  });

  test("the server failing on it, only it fails; 現在再試 tries again at once", async () => {
    const server = newServer();
    const device = await newDevice();
    let failing = true;
    await signIn(server, device, {
      openVault: refusing(server, "掃描/合約.pdf", () => (failing ? "failed" : undefined)),
    });
    await syncToFolderAndSettle();

    await writeAt(device.folder, "掃描/合約.pdf", "contract");
    lookNow();

    await expect.poll(statusText, SYNCED).toBe("1 個檔案同步失敗");
    await userEvent.click(page.getByRole("button", { name: "1 個檔案同步失敗" }));
    // 15 s after the first sync that failed, longer after each other.
    expect(detailsText()).toMatch(/掃描\/合約\.pdf伺服器出錯，\d+ 秒後自動再試/);

    failing = false;
    await userEvent.click(page.getByRole("button", { name: "現在再試" }));

    await expect.poll(() => textOn(server, "掃描/合約.pdf"), SYNCED).toBe("contract");
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });
});

// A folder that already holds files (#194) -------------------------------------

/** Every file of the vault on the server, by path. */
const filesOnServer = async (server: FakeKushiServer): Promise<string[]> => {
  const listing = await server.vault("日記本").list();
  if (listing._tag === "Err") return panic("list failed");
  return listing.value.entries
    .filter((entry) => entry.kind === "file")
    .map((entry) => entry.path)
    .toSorted();
};

/** A folder as Obsidian leaves it: notes, a picture, and its own settings. */
const obsidianFolder = async () => {
  const device = await newDevice("Obsidian 筆記");
  await writeAt(device.folder, "a.md", "# 甲\n");
  await writeAt(device.folder, "日記/散步.md", "# 散步\n");
  await writeAt(device.folder, "圖/p.txt", "not a note");
  await writeAt(device.folder, ".obsidian/app.json", "{}");
  return device;
};

const emptyVault = () => newServer({ 日記本: { files: {} } });

const dialogText = () => document.querySelector("dialog[open]")?.textContent ?? "";

describe("同步到電腦上已經有檔案的目錄", () => {
  test("into an empty vault, it asks first, then uploads the folder and syncs it", async () => {
    const server = emptyVault();
    const device = await obsidianFolder();
    await signIn(server, device);

    await syncToFolder();

    await expect
      .element(page.getByRole("dialog", { name: "把「Obsidian 筆記」目錄和「日記本」同步？" }))
      .toBeVisible();
    expect(dialogText()).toContain(
      "「日記本」現在是空的。目錄裡的 2 篇筆記和 1 個其他檔案會上傳到「日記本」，之後這個目錄和「日記本」保持同步。",
    );
    expect(dialogText()).toContain("不上傳：.obsidian/");
    // Nothing is written before the confirmation.
    expect(await filesIn(device.folder)).not.toContain(".kushi/ignore");

    await userEvent.click(page.getByRole("button", { name: "上傳並同步" }));

    await expect
      .poll(() => filesOnServer(server), SYNCED)
      .toEqual([".kushi/ignore", "a.md", "圖/p.txt", "日記/散步.md"]);
    expect(await textAt(device.folder, ".kushi/ignore")).toBe(DEFAULT_IGNORE_TEXT);
    await expect
      .poll(() => filesIn(device.folder), SYNCED)
      .toEqual(expect.arrayContaining([".kushi/local/binding.json", ".kushi/local/state.json"]));
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("a folder with its own .kushi/ignore keeps it, and its rules decide what goes up", async () => {
    const server = emptyVault();
    const device = await newDevice("Obsidian 筆記");
    await writeAt(device.folder, ".kushi/ignore", "草稿/\n");
    await writeAt(device.folder, "a.md", "# 甲\n");
    await writeAt(device.folder, "草稿/想法.md", "# 想法\n");
    await signIn(server, device);
    await syncToFolder();

    await expect.poll(dialogText).toContain("不上傳：草稿/");
    await userEvent.click(page.getByRole("button", { name: "上傳並同步" }));

    await expect.poll(() => filesOnServer(server), SYNCED).toEqual([".kushi/ignore", "a.md"]);
    expect(await textAt(device.folder, ".kushi/ignore")).toBe("草稿/\n");
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });

  test("when the vault has files too, it refuses and writes nothing, and another folder can be picked", async () => {
    const server = newServer();
    const device = await newDevice("Obsidian 筆記");
    await writeAt(device.folder, "筆記.md", "# 筆記\n");
    const other = await newDevice();
    let picks = 0;
    const picker: DirectoryPicker = {
      showDirectoryPicker: async () => {
        picks += 1;
        return picks === 1 ? device.folder : other.folder;
      },
    };
    await signIn(server, device, { picker });

    await syncToFolder();

    await expect
      .element(page.getByRole("dialog", { name: "不能把「Obsidian 筆記」和「日記本」同步" }))
      .toBeVisible();
    expect(dialogText()).toContain(
      "「Obsidian 筆記」和「日記本」都已經有檔案。請選一個空目錄；要把「Obsidian 筆記」裡的檔案放進「日記本」，請把它拖到側欄上匯入。",
    );
    expect(await filesIn(device.folder)).toEqual(["筆記.md"]);
    expect(await filesOnServer(server)).toEqual(["a.md", "圖/p.png", "日記/散步.md"]);

    await userEvent.click(page.getByRole("button", { name: "選其他目錄…" }));

    await expect.poll(() => filesIn(other.folder), SYNCED).toEqual(EVERY_FILE);
    expect(await filesIn(device.folder)).toEqual(["筆記.md"]);
  });

  test("while the folder uploads, the top bar says how far", async () => {
    const server = emptyVault();
    const device = await obsidianFolder();
    // The picture goes up only once the test lets it.
    let letThrough: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      letThrough = resolve;
    });
    const holding: OpenServerVault = (vault) => {
      const inner = server.openVault(vault);
      return {
        ...inner,
        create: async (path, content) => {
          if (path === "圖/p.txt") await held;
          return inner.create(path, content);
        },
      };
    };
    await signIn(server, device, { openVault: holding });
    await syncToFolder();
    await userEvent.click(page.getByRole("button", { name: "上傳並同步" }));

    await expect.poll(statusText, SYNCED).toMatch(/^上傳中 \d+%$/);
    await userEvent.click(page.getByRole("button", { name: /^上傳中/ }));
    await expect.poll(detailsText).toContain("正在把電腦上的「Obsidian 筆記」目錄上傳到「日記本」");
    letThrough();
    await expect.poll(syncState, SYNCED).toBe("Synced");
  });
});
