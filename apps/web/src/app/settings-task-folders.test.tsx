// 任務的目錄 on the settings page: where a folder made for a task goes, and the
// template of its main note, kept in the vault's `.kushi/settings.json`.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { openAppOn, vaultOf } from "./tasks/testing.ts";
import { showFileTreeIn, unmountApps } from "./testing.tsx";
import { SETTINGS } from "./today-testing.ts";

afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const FILES = { "專案/搬家.md": "", "範本/專案.md": "## 筆記\n" };
const stored = (vault: MemoryVault): unknown => JSON.parse(vault.textOf(SETTINGS) ?? "null");
const settings = (taskFolders: Readonly<Record<string, string>>) =>
  JSON.stringify({ version: 1, changedAt: "2026-12-20T09:00:00.000Z", taskFolders });
const section = () => page.getByRole("region", { name: "任務的目錄" });
const folderBox = () => section().getByRole("button", { name: /^放在哪裡/ });
const templateBox = () => section().getByRole("button", { name: /^主筆記的範本/ });
const choose = async (name: string) => {
  await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
  await userEvent.click(page.getByRole("dialog").getByRole("option", { name, exact: true }));
};

test("where the folders go and their template are chosen, kept in the vault, and let go of", async () => {
  const vault = vaultOf(FILES);
  await openAppOn(vault, "/settings");
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 還沒選 選擇…");
  await userEvent.click(folderBox());
  await choose("專案");
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 專案 更改…");
  await userEvent.click(templateBox());
  await choose("範本/專案");
  await expect.element(templateBox()).toHaveAccessibleName("主筆記的範本 專案 範本 更改…");
  expect(stored(vault)).toMatchObject({
    taskFolders: { folder: "專案", template: "範本/專案.md" },
  });
  await userEvent.click(section().getByRole("button", { name: "不用範本" }));
  await userEvent.click(section().getByRole("button", { name: "不指定目錄" }));
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 還沒選 選擇…");
  await expect.poll(() => stored(vault)).not.toHaveProperty("taskFolders");
});

test("the vault's top level can be chosen, the only place in a vault with no folder", async () => {
  const vault = vaultOf();
  await openAppOn(vault, "/settings");
  await userEvent.click(folderBox());
  await choose("/ 筆記庫最上層");
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 筆記庫最上層 更改…");
  await expect.element(folderBox()).not.toHaveAccessibleDescription(/找不到/);
  expect(stored(vault)).toMatchObject({ taskFolders: { folder: "/" } });
});

test("gone from the vault, both are said so and stay as they were set", async () => {
  const text = settings({ folder: "計畫", template: "範本/計畫.md" });
  const vault = vaultOf({ ...FILES, [SETTINGS]: text });
  await openAppOn(vault, "/settings");
  await expect.element(folderBox()).toHaveAccessibleDescription(/^找不到「計畫」/);
  await expect.element(templateBox()).toHaveAccessibleDescription(/^找不到「範本\/計畫」/);
  expect(vault.textOf(SETTINGS)).toBe(text);
});

test("moved in Kushi, both follow", async () => {
  showFileTreeIn("筆記庫");
  const vault = vaultOf({
    ...FILES,
    [SETTINGS]: settings({ folder: "專案", template: "範本/專案.md" }),
  });
  await openAppOn(vault, "/settings");
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 專案 更改…");
  for (const [name, to] of [
    ["專案", "計畫"],
    ["範本", "樣板"],
  ] as const) {
    await userEvent.click(page.getByRole("treeitem", { name, exact: true }), { button: "right" });
    await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
    await userEvent.keyboard(`${to}{Enter}`);
    await expect.element(page.getByRole("treeitem", { name: to, exact: true })).toBeVisible();
  }
  await expect.element(folderBox()).toHaveAccessibleName("放在哪裡 計畫 更改…");
  await expect
    .poll(() => stored(vault))
    .toMatchObject({ taskFolders: { folder: "計畫", template: "樣板/專案.md" } });
});
