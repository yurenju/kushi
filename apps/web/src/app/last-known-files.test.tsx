// A vault that knows what it last held (`lastTree`) shows that while it is
// first listed (上次的檔案清單), and forgets nothing for what is not in it.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  childPath,
  type Vault,
  VaultAccessFailed,
  type VaultEntry,
} from "@kushi/core/core/vault/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { err } from "@kushi/core/lib/result/index.ts";
import { createMemoryRecorder } from "@kushi/core/sync/diagnostics/index.ts";
import { noDiagnostics } from "../adapters/diagnostics.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { askToDelete, dialog, dialogButton } from "./delete-testing.ts";
import {
  addressOf,
  filterPathShown,
  renderApp,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";

const VAULT = "日記本";
const RECENT = `kushi-recent-notes:${VAULT}`;
const FILTER = `kushi-filter-folder:${VAULT}`;
const EXPANDED = `kushi-expanded-folders:${VAULT}`;

afterEach(async () => {
  await showOnComputer();
  unmountApps();
  localStorage.clear();
});

const fileAt = (raw: string): VaultEntry => ({
  kind: "file",
  name: raw,
  path: childPath(undefined, raw),
  modifiedAt: 1,
});

/** What the vault was last known to hold: 想法.md, 舊.md and 專案/一.md. */
const LAST: readonly VaultEntry[] = [
  fileAt("想法.md"),
  fileAt("舊.md"),
  {
    kind: "folder",
    name: "專案",
    path: childPath(undefined, "專案"),
    children: [
      { ...fileAt("一.md"), kind: "file", path: childPath(childPath(undefined, "專案"), "一.md") },
    ],
  },
];

/**
 * The app on a vault with 想法.md, 新/計畫.md and more in 專案, known as
 * `LAST`; `walked` ends its listing, and `cannotWalk` has it fail.
 */
const openWalking = async (path: string, more: Readonly<Record<string, string>> = {}) => {
  const files = {
    ...more,
    "想法.md": "見[[計畫]]\n最後一行",
    "新/計畫.md": "見[[想法]]\n最後一行",
    "專案/一.md": "一",
    "專案/二.md": "二",
  };
  const memory = createMemoryVault({ name: VAULT, files });
  const walk = Promise.withResolvers<"walked" | "failed">();
  const vault: Vault = {
    ...memory,
    listTree: async () => {
      const ended = await walk.promise;
      return ended === "failed" ? err(new VaultAccessFailed("gone")) : memory.listTree();
    },
    lastTree: async () => LAST,
  };
  const recorder = createMemoryRecorder();
  const { router } = await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    diagnostics: { ...noDiagnostics, recorder, recorderFor: () => recorder },
  });
  const started = () => recorder.events.filter(({ _tag }) => _tag === "AppStarted");
  return {
    memory,
    router,
    started,
    walked: () => walk.resolve("walked"),
    cannotWalk: () => walk.resolve("failed"),
  };
};

const row = (name: string) => page.getByRole("treeitem", { name });

test("the files last known show while the vault is listed, starting counts as over, and then those there are", async () => {
  showFileTreeIn(VAULT);
  const { walked, started } = await openWalking("/");

  await expect.element(row("舊")).toBeVisible();
  await expect.poll(started).toMatchObject([{ outcome: "ready" }]);

  walked();
  await expect.element(row("新")).toBeVisible();
  await expect.element(row("舊")).not.toBeInTheDocument();
  expect(started()).toHaveLength(1);
});

test("a recent note and an open folder not among them are kept, being there once listed", async () => {
  showFileTreeIn(VAULT);
  localStorage.setItem(EXPANDED, JSON.stringify(["新"]));
  const { walked } = await openWalking("/n/新/計畫.md");
  await expect.element(row("舊")).toBeVisible();

  expect(localStorage.getItem(RECENT)).toContain("新/計畫.md");
  expect(localStorage.getItem(EXPANDED)).toContain("新");

  walked();
  await expect.element(row("計畫")).toBeVisible();
  expect(localStorage.getItem(RECENT)).toContain("新/計畫.md");
});

test("a folder at the address and not among them is not said to be gone before the vault is listed", async () => {
  showFileTreeIn(VAULT);
  const { walked } = await openWalking("/f/沒有");
  await expect.element(row("舊")).toBeVisible();
  const gone = page.getByText("找不到目錄");
  await expect.element(gone).not.toBeInTheDocument();

  walked();
  await expect.element(gone.first()).toBeVisible();
});

test("a folder at the address and not among them is said not to be listed when the vault cannot be", async () => {
  await showOnPhone();
  const { cannotWalk } = await openWalking("/f/新");
  await expect.element(page.getByText("正在列出筆記…")).toBeVisible();

  cannotWalk();
  await expect.element(page.getByText("沒辦法列出筆記。")).toBeVisible();
});

test("a link to a note not among them is not said to lead nowhere before the vault is listed", async () => {
  showFileTreeIn(VAULT);
  const { walked, router } = await openWalking("/n/想法.md");
  await expect.element(row("舊")).toBeVisible();
  const follow = () =>
    userEvent.click(page.getByRole("textbox").getByText("計畫"), {
      modifiers: ["ControlOrMeta"],
    });
  await follow();
  await expect.element(page.getByText("還沒列完筆記庫的檔案，等一下再點一次。")).toBeVisible();

  walked();
  await expect.element(row("新")).toBeVisible();
  await follow();
  await expect.poll(() => addressOf(router)).toBe("/n/新/計畫.md");
});

test("a filter folder not among them stays, being there once listed", async () => {
  localStorage.setItem(FILTER, "新");
  const { walked } = await openWalking("/");
  await expect.element(page.getByText("這裡沒有筆記。")).toBeVisible();
  expect(filterPathShown()).toEqual(["全部", "新"]);

  walked();
  await expect.element(page.getByRole("link", { name: /計畫/u })).toBeVisible();
  expect(filterPathShown()).toEqual(["全部", "新"]);
});

test("deleting a note asks about the notes linking to it once the vault is listed", async () => {
  showFileTreeIn(VAULT);
  const { walked } = await openWalking("/");
  await askToDelete("想法");
  await expect.element(dialogButton("刪除")).toBeDisabled();

  walked();
  await expect
    .poll(() => dialog().getByRole("status").query()?.textContent)
    .toContain("有 1 篇筆記連到它");
});

test("renaming a folder takes along the open note in it that is not among them", async () => {
  showFileTreeIn(VAULT);
  const { walked, router, memory } = await openWalking("/n/專案/二.md");
  await userEvent.click(row("專案"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/u }));
  await userEvent.keyboard("工作{Enter}");
  walked();

  await expect.poll(() => addressOf(router)).toBe("/n/工作/二.md");
  expect(memory.textOf("工作/二.md")).toBe("二");
});

test("the daily notes' folder not among them is not said to be missing before the vault is listed", async () => {
  showFileTreeIn(VAULT);
  const settings = {
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "沒有" },
  };
  const { walked } = await openWalking("/settings", {
    ".kushi/settings.json": JSON.stringify(settings),
  });
  const box = page.getByRole("button", { name: /^目錄/u });
  await expect.element(row("舊")).toBeVisible();
  await expect.element(box).toHaveAccessibleName("目錄 沒有 更改…");
  await expect.element(box).not.toHaveAccessibleDescription();

  walked();
  await expect.element(box).toHaveAccessibleDescription(/^找不到「沒有」/u);
});

const DAY = "/day/2026-12-23";
const daily = {
  ".kushi/settings.json": JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "專案" },
  }),
};
const day = () => page.getByRole("heading", { level: 1, name: "2026-12-23" });
const newTask = () => page.getByRole("combobox", { name: "新增任務" });

test("a day's note not among them is not said to be missing, nor made again, before the vault is listed", async () => {
  const path = "專案/舊的/2026-12-23.md";
  const { walked, router } = await openWalking(DAY, { ...daily, [path]: "寫過了" });
  await expect.element(day()).toBeVisible();
  await expect.element(newTask()).toBeVisible();
  // Long enough for the settings to be read too.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(page.getByText(/^還沒有這一天的筆記/).query()).toBeNull();
  expect(document.querySelector(".kushi-editor")).toBeNull();

  walked();
  await expect.poll(() => addressOf(router)).toBe(`/n/${path}`);
  await expect.poll(() => document.querySelector(".kushi-editor-text")?.textContent).toBe("寫過了");
});

test("a task being typed on a day stays as the vault gets listed and the note can be written", async () => {
  const { walked } = await openWalking(DAY, daily);
  await userEvent.click(newTask());
  await userEvent.keyboard("買牛奶");

  walked();
  await expect.element(page.getByText(/^還沒有這一天的筆記/)).toBeVisible();
  await expect.poll(() => document.querySelector(".kushi-editor")).not.toBeNull();
  await expect.element(newTask()).toHaveValue("買牛奶");
  await expect.element(newTask()).toHaveFocus();
});

test("the daily notes' folder not among them is not said to be missing on a day either", async () => {
  const settings = daily[".kushi/settings.json"].replace("專案", "新");
  const { walked } = await openWalking(DAY, { ".kushi/settings.json": settings });
  await expect.element(day()).toBeVisible();
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(page.getByText(/^找不到「新」/).query()).toBeNull();

  walked();
  await expect.element(page.getByText(/^還沒有這一天的筆記/)).toBeVisible();
});
