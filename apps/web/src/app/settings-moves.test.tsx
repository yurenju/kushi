// The settings that go with the vault follow what Kushi moves: the folder of
// the daily notes and their template (範本).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { settingsPath } from "@kushi/core/core/settings/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { openAppOn, vaultOf } from "./tasks/testing.ts";
import { addressOf, comeBack, showFileTreeIn, unmountApps } from "./testing.tsx";
import { editorText, notices, ready, settings, SETTINGS, typeOn } from "./today-testing.ts";
import { openWithPhone } from "./two-devices-testing.ts";

beforeEach(() => {
  showFileTreeIn("筆記庫");
  showFileTreeIn("日記本");
});
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const FOLDER = "生活/日記";
const TEMPLATE = "生活/範本/每日.md";
const FILES = {
  [`${FOLDER}/2026-12-23.md`]: "今天的\n",
  [TEMPLATE]: "## {{date}}\n",
  "生活/日記本/a.md": "",
  "封存/a.md": "",
  [SETTINGS]: settings({ folder: FOLDER, template: TEMPLATE, subfolders: "year", weekly: 1 }),
};

const row = (name: string) => page.getByRole("treeitem", { name, exact: true });
const rename = async (name: string, to: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /改名/ }));
  await userEvent.keyboard(`${to}{Enter}`);
};
const moveTo = async (name: string, folder: string) => {
  await userEvent.click(row(name), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "搬移到…" }));
  await expect.element(page.getByRole("dialog").getByRole("combobox")).toHaveFocus();
  await userEvent.keyboard(`${folder}{Enter}`);
};
const dailyIn = (text: string | undefined): Readonly<Record<string, unknown>> => {
  const file: unknown = JSON.parse(text ?? panic("no settings file"));
  const daily = isRecord(file) ? file["dailyNotes"] : undefined;
  return isRecord(daily) ? daily : panic("no daily notes in the settings file");
};
const dailyOf = (vault: MemoryVault) => dailyIn(vault.textOf(SETTINGS));
/** The app on the settings page, the folder 生活 open in the tree. */
const open = async (files: Readonly<Record<string, string>> = {}) => {
  const app = await openAppOn(vaultOf({ ...FILES, ...files }), "/settings");
  await userEvent.click(row("生活"));
  await expect.element(row("日記")).toBeVisible();
  return app;
};
const main = () => page.getByRole("main");

/** Has `vault` fail to write its settings; what it returns says whether it still does. */
const settingsFailing = (vault: MemoryVault): ((fails: boolean) => void) => {
  const { writeNote } = vault;
  let isFailing = true;
  Object.assign(vault, {
    writeNote: async (...args: Parameters<typeof writeNote>) =>
      isFailing && args[0] === SETTINGS
        ? { _tag: "Err", error: { _tag: "VaultAccessFailed", cause: undefined } }
        : writeNote(...args),
  });
  return (fails) => {
    isFailing = fails;
  };
};

describe("moved in Kushi", () => {
  test("the folder renamed, and the template too, are where the settings say", async () => {
    const { vault } = await open();
    await rename("日記", "日誌");
    await expect.element(main().getByRole("button", { name: /^目錄 生活\/日誌 / })).toBeVisible();
    expect(dailyOf(vault)).toEqual({
      folder: "生活/日誌",
      template: TEMPLATE,
      subfolders: "year",
      weekly: 1,
    });
    await userEvent.click(row("範本"));
    await rename("每日", "每天");
    await expect.element(main().getByRole("button", { name: /^範本 每天 / })).toBeVisible();
    expect(dailyOf(vault)).toMatchObject({ folder: "生活/日誌", template: "生活/範本/每天.md" });
    await expect.element(main().getByText(/找不到/)).not.toBeInTheDocument();
  });

  test("a folder above both moved, is one change of the settings", async () => {
    const { vault } = await open();
    const writes = vi.spyOn(vault, "writeNote");
    await moveTo("生活", "封存");
    await expect.poll(() => dailyOf(vault)["folder"]).toBe("封存/生活/日記");
    expect(dailyOf(vault)["template"]).toBe("封存/生活/範本/每日.md");
    expect(writes.mock.calls.filter(([path]) => path === SETTINGS)).toHaveLength(1);
  });

  test("a name that only begins the same leaves the settings file as it is", async () => {
    const { vault } = await open();
    await rename("日記本", "手帳");
    await expect.poll(() => vault.textOf("生活/手帳/a.md")).toBe("");
    await expect.poll(notices).toContain("已改名為「手帳」。");
    expect(vault.textOf(SETTINGS)).toBe(FILES[SETTINGS]);
  });

  test("with no settings file, none is made; one that cannot be read is left alone, with nothing said of it", async () => {
    const vault = vaultOf({ "日記/a.md": "" });
    await openAppOn(vault, "/tasks");
    await rename("日記", "日誌");
    await expect.poll(() => vault.textOf("日誌/a.md")).toBe("");
    vault.writeOutside(SETTINGS, "{ 壞了");
    await rename("日誌", "日記");
    await expect.poll(() => vault.textOf("日記/a.md")).toBe("");
    await expect.element(row("日記")).toBeVisible();
    expect(vault.textOf(SETTINGS)).toBe("{ 壞了");
    expect(notices()).not.toContain("設定");
  });

  test("a move that fails leaves the settings as they are", async () => {
    const { vault } = await open();
    vault.failWrites(true);
    await rename("日記", "日誌");
    await expect.poll(notices).toContain("沒有改名");
    vault.failWrites(false);
    expect(vault.textOf(SETTINGS)).toBe(FILES[SETTINGS]);
  });

  test("not written, it says so, and 再試一次 writes them", async () => {
    const { vault } = await open();
    const failSettings = settingsFailing(vault);
    await rename("日記", "日誌");
    await expect.poll(notices).toContain("設定沒有存進去。");
    failSettings(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.poll(() => dailyOf(vault)["folder"]).toBe("生活/日誌");
  });

  test("not written, what it says stays over a move of something else, and follows the next move too", async () => {
    const { vault } = await open();
    const failSettings = settingsFailing(vault);
    await rename("日記本", "手帳");
    await expect.element(row("手帳")).toBeVisible();
    expect(notices()).not.toContain("設定");
    await rename("日記", "日誌");
    await expect.poll(notices).toContain("設定沒有存進去。");
    failSettings(false);
    await rename("日誌", "每天");
    await expect.poll(() => dailyOf(vault)["folder"]).toBe("生活/每天");
    await expect.poll(notices).not.toContain("設定");
  });

  test("not written, it is with the next choice made", async () => {
    const { vault } = await open();
    const failSettings = settingsFailing(vault);
    await rename("日記", "日誌");
    await expect.poll(notices).toContain("設定沒有存進去。");
    failSettings(false);
    await userEvent.click(main().getByRole("button", { name: "不用範本" }));
    await expect.poll(() => dailyOf(vault)["template"]).toBeUndefined();
    expect(dailyOf(vault)["folder"]).toBe("生活/日誌");
  });

  test("a notice that a choice was not saved stays over a move of something else", async () => {
    const { vault } = await open();
    settingsFailing(vault);
    await userEvent.click(main().getByRole("button", { name: "不用範本" }));
    await expect.poll(notices).toContain("設定沒有存進去。");
    await rename("日記本", "手帳");
    await expect.element(row("手帳")).toBeVisible();
    await expect.poll(notices).toContain("已改名為「手帳」。");
    expect(notices()).toContain("設定沒有存進去。");
  });

  test("the folder and the template moved, today's new note goes there and starts from it", async () => {
    const { vault, clock, router } = await openAppOn(
      vaultOf({ ...FILES, "生活/日記/2026-12-22.md": "" }),
      "/settings",
    );
    vault.deleteOutside(`${FOLDER}/2026-12-23.md`);
    comeBack();
    await userEvent.click(row("生活"));
    await moveTo("日記", "封存");
    await expect.poll(() => dailyOf(vault)["folder"]).toBe("封存/日記");
    await userEvent.click(row("範本"));
    await moveTo("每日", "封存");
    await expect.poll(() => dailyOf(vault)["template"]).toBe("封存/每日.md");
    await router.navigate({ to: "/day/$day", params: { day: "2026-12-23" } });
    await expect.poll(editorText).toBe("## 2026-12-23");
    await ready();
    await typeOn("早安 ");
    clock.advance(1000);
    await expect
      .poll(() => vault.textOf("封存/日記/2026/2026-12-23.md"))
      .toBe("早安 ## 2026-12-23\n");
  });

  test("the daily note open stays its day's, at its new address", async () => {
    const app = await openAppOn(vaultOf(FILES), `/n/${encodeURI(FOLDER)}/2026-12-23.md`);
    await expect.element(page.getByRole("button", { name: "選日期" })).toBeVisible();
    await rename("日記", "日誌");
    await expect.poll(() => addressOf(app.router)).toBe("/n/生活/日誌/2026-12-23.md");
    await expect.element(page.getByRole("button", { name: "選日期" })).toBeVisible();
  });
});

test("deleted, or moved outside Kushi, the settings stay, and the settings page says so", async () => {
  const { vault } = await open();
  await userEvent.click(row("範本"));
  await userEvent.click(row("每日"), { button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: /^刪除/ }));
  await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "刪除" }));
  await expect.element(main().getByText(/找不到「生活\/範本\/每日」/)).toBeVisible();
  vault.deleteOutside(`${FOLDER}/2026-12-23.md`);
  vault.writeOutside("別處/2026-12-23.md", "今天的\n");
  comeBack();
  await expect.element(row("別處")).toBeVisible();
  expect(vault.textOf(SETTINGS)).toBe(FILES[SETTINGS]);
});

test("on a Kushi server, the other devices have it too", async () => {
  const app = await openWithPhone(FILES, "/settings", new Date(2026, 11, 23, 9));
  await rename("生活", "人生");
  await expect
    .poll(async () => dailyIn((await app.onServer(settingsPath))?.text))
    .toMatchObject({ folder: "人生/日記", template: "人生/範本/每日.md" });
  expect(await app.onServer(notePath("人生/範本/每日.md"))).toBeDefined();
  // The server changed them as it moved: nothing was left for the app to write.
  await expect.element(main().getByRole("button", { name: /^目錄 人生\/日記 / })).toBeVisible();
  expect(app.writes).toEqual([]);
});
