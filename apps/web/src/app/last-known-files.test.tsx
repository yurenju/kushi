// A vault that knows what it last held (`lastTree`) shows that while it is
// first listed (上次的檔案清單), and forgets nothing for what is not in it.
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { childPath, type Vault, type VaultEntry } from "@kushi/core/core/vault/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { createMemoryRecorder } from "@kushi/core/sync/diagnostics/index.ts";
import { noDiagnostics } from "../adapters/diagnostics.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { renderApp, showFileTreeIn, unmountApps } from "./testing.tsx";

const VAULT = "日記本";
const RECENT = `kushi-recent-notes:${VAULT}`;
const EXPANDED = `kushi-expanded-folders:${VAULT}`;

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const fileAt = (raw: string): VaultEntry => ({
  kind: "file",
  name: raw,
  path: childPath(undefined, raw),
  modifiedAt: 1,
});

/** The app on a vault with 想法.md and 新/計畫.md, last known to hold 想法.md and 舊.md; `walked` ends its listing. */
const openWalking = async (path: string) => {
  const files = { "想法.md": "# 想法\n", "新/計畫.md": "# 計畫\n" };
  const memory = createMemoryVault({ name: VAULT, files });
  const walk = Promise.withResolvers<void>();
  const vault: Vault = {
    ...memory,
    listTree: async () => {
      await walk.promise;
      return memory.listTree();
    },
    lastTree: async () => [fileAt("想法.md"), fileAt("舊.md")],
  };
  const recorder = createMemoryRecorder();
  await renderApp(path, fakeVaultSource({ start: { _tag: "Ready", vault } }), {
    diagnostics: { ...noDiagnostics, recorder, recorderFor: () => recorder },
  });
  const started = () => recorder.events.filter(({ _tag }) => _tag === "AppStarted");
  return { walked: walk.resolve, started };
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
