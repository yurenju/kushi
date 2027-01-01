// 每日筆記 on the settings page: the folder the daily notes are in, kept in
// the vault's `.kushi/settings.json`.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { noPublishing } from "@kushi/core/core/publishing/index.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { fileSystemVault } from "../adapters/file-system-vault.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { inChromium } from "../editor/view/testing.ts";
import { createNotices } from "./notice/notices.ts";
import { createVaultSettings } from "./settings/vault-settings.ts";
import {
  comeBack,
  emulateTouchScreen,
  renderApp,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

const SETTINGS = ".kushi/settings.json";

afterEach(unmountApps);

const NOW = new Date(Date.UTC(2026, 11, 23, 9));
const settingsText = (more: Record<string, unknown> = {}, daily: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "日記", ...daily },
    ...more,
  });

const vaultOf = (files: Readonly<Record<string, string>> = {}) =>
  createMemoryVault({
    name: "筆記庫",
    files: { "日記/2026/2026-12-23.md": "", "專案/搬家.md": "", ...files },
  });
const openOn = async (vault: MemoryVault) => {
  const clock = createManualClock(NOW);
  await renderApp("/settings", fakeVaultSource({ start: { _tag: "Ready", vault } }), { clock });
  return { vault, clock };
};

const section = () => page.getByRole("region", { name: "每日筆記" });
const folderBox = () => section().getByRole("button", { name: /^目錄/ });
const letGo = () => section().getByRole("button", { name: "不用每日筆記" });
const dialog = () => page.getByRole("dialog", { name: "每日筆記放在哪個目錄？" });
/** The folder `name` in the dialog, whatever is said beside it. */
const option = (name: string) =>
  dialog().getByRole("option", { name: new RegExp(`^${name}( 目前的)?$`) });
const choose = async (folder: string) => {
  await userEvent.click(folderBox());
  await userEvent.click(option(folder));
};
const stored = (vault: MemoryVault): unknown => JSON.parse(vault.textOf(SETTINGS) ?? "null");

describe("the folder of the daily notes", () => {
  test("is chosen from the vault's folders, and there the next time; the file is made only then", async () => {
    const { vault } = await openOn(vaultOf());
    await expect.element(folderBox()).toHaveAccessibleName("目錄 還沒選 選擇…");
    expect(textsOf(".settings-page h2")[0]).toBe("每日筆記");
    await expect.element(section().getByText("跟著筆記庫，每台裝置都一樣。")).toBeVisible();
    await expect.element(letGo()).not.toBeInTheDocument();

    await userEvent.click(folderBox());
    await expect.element(option("日記/2026")).toBeVisible();
    expect(textsOf("dialog[open] [role=option]")).toEqual(["日記", "日記/2026", "專案"]);
    expect(vault.textOf(SETTINGS)).toBeUndefined();
    await userEvent.click(option("日記"));
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(folderBox()).toHaveFocus();
    expect(stored(vault)).toEqual({
      version: 1,
      changedAt: "2026-12-23T09:00:00.000Z",
      dailyNotes: { folder: "日記" },
    });

    unmountApps();
    await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
  });

  test("changed and let go of, tells when, and leaves the fields it does not know", async () => {
    const vault = vaultOf({ [SETTINGS]: settingsText({ calendar: 1 }, { weekly: "每週.md" }) });
    const { clock } = await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    await choose("專案");
    await expect.element(folderBox()).toHaveAccessibleName("目錄 專案 更改…");
    expect(stored(vault)).toEqual({
      version: 1,
      changedAt: "2026-12-23T09:00:00.000Z",
      dailyNotes: { folder: "專案", weekly: "每週.md" },
      calendar: 1,
    });
    clock.advance(60_000);
    await userEvent.click(letGo());
    await expect.element(folderBox()).toHaveAccessibleName("目錄 還沒選 選擇…");
    // The button is gone: the focus is on what is there for the same setting.
    await expect.element(folderBox()).toHaveFocus();
    expect(stored(vault)).toEqual({
      version: 1,
      changedAt: "2026-12-23T09:01:00.000Z",
      dailyNotes: { weekly: "每週.md" },
      calendar: 1,
    });
  });

  test("the same one chosen again, or none, changes nothing", async () => {
    const vault = vaultOf({ [SETTINGS]: settingsText() });
    await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    await choose("日記");
    await userEvent.click(folderBox());
    await userEvent.click(dialog().getByRole("button", { name: "取消" }));
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(vault.textOf(SETTINGS)).toBe(settingsText());
  });

  test("gone from the vault is said so, and stays as it was set", async () => {
    const vault = vaultOf({ [SETTINGS]: settingsText({}, { folder: "日誌" }) });
    await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日誌 更改…");
    await expect.element(folderBox()).toHaveAccessibleDescription(/^找不到「日誌」/);
    expect(vault.textOf(SETTINGS)).toBe(settingsText({}, { folder: "日誌" }));
    await choose("日記");
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    await expect.element(section().getByText(/找不到/)).not.toBeInTheDocument();
  });

  test("the one shown chosen again, when the file has another by then, is written", async () => {
    const vault = vaultOf({ [SETTINGS]: settingsText() });
    await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    vault.writeOutside(SETTINGS, settingsText({}, { folder: "專案" }));
    await choose("日記");
    await expect
      .poll(() => stored(vault))
      .toMatchObject({ changedAt: "2026-12-23T09:00:00.000Z", dailyNotes: { folder: "日記" } });
  });

  test("changed by something else shows on coming back", async () => {
    const vault = vaultOf();
    await openOn(vault);
    await expect.element(folderBox()).toHaveAccessibleName("目錄 還沒選 選擇…");
    vault.writeOutside(SETTINGS, settingsText());
    comeBack();
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
  });
});

describe("the subfolders of new daily notes", () => {
  const rule = (name: string) => section().getByRole("radio", { name, exact: true });
  /** Each choice: its name, and today's note by it. */
  const choices = () =>
    Array.from(section().element().querySelectorAll(".settings-option"), (each) =>
      Array.from(each.querySelectorAll("span > span"), ({ textContent }) => textContent),
    );
  const today = () => section().getByText(/^今天的筆記/);

  test("are none until chosen; each choice says where today's note goes by it", async () => {
    const { vault } = await openOn(
      vaultOf({ "日記/2026/2026-12-23.md": "", "專案/日誌/a.md": "" }),
    );
    await expect.element(rule("不分")).toBeChecked();
    expect(choices()).toEqual([
      ["不分", "2026-12-23.md"],
      ["依年", "2026/2026-12-23.md"],
      ["依年月", "2026/2026-12/2026-12-23.md"],
    ]);
    await expect.element(today()).not.toBeInTheDocument();
    await choose("專案/日誌");
    await expect.element(today()).toMatchTextContent("今天的筆記會是 專案/日誌/2026-12-23.md");
    await userEvent.click(rule("依年月"));
    await expect.element(rule("依年月")).toBeChecked();
    await expect
      .element(today())
      .toMatchTextContent("今天的筆記會是 專案/日誌/2026/2026-12/2026-12-23.md");
    expect(choices()[1]).toEqual(["依年", "專案/日誌/2026/2026-12-23.md"]);
    expect(stored(vault)).toMatchObject({
      dailyNotes: { folder: "專案/日誌", subfolders: "month" },
    });
    // From the keyboard too.
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(rule("依年")).toBeChecked();
    await expect.element(rule("依年")).toHaveFocus();
    expect(stored(vault)).toMatchObject({ dailyNotes: { subfolders: "year" } });
  });

  test("changed, leave the notes there are: today's is said to be where it is", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(today()).toMatchTextContent("今天的筆記在 日記/2026/2026-12-23.md");
    await userEvent.click(rule("依年月"));
    await expect.element(rule("依年月")).toBeChecked();
    await expect.element(today()).toMatchTextContent("今天的筆記在 日記/2026/2026-12-23.md");
    expect(vault.textOf("日記/2026/2026-12-23.md")).toBe("");
  });

  test("not written, stay as the file has them, and say so", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(rule("不分")).toBeEnabled();
    vault.failWrites(true);
    await userEvent.click(rule("依年"));
    await expect.element(page.getByText("設定沒有存進去。")).toBeVisible();
    await expect.element(rule("不分")).toBeChecked();
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.element(rule("依年")).toBeChecked();
  });

  test("cannot be chosen while the settings cannot be read", async () => {
    await openOn(vaultOf({ [SETTINGS]: "{ 壞了" }));
    await expect.element(section().getByRole("alert")).toBeVisible();
    await expect.element(rule("依年")).toBeDisabled();
    await expect.element(today()).not.toBeInTheDocument();
  });
});

describe("the template of new daily notes", () => {
  const templateBox = () => section().getByRole("button", { name: /^範本/ });
  const noTemplate = () => section().getByRole("button", { name: "不用範本" });
  const chooser = () => page.getByRole("dialog", { name: "新的每日筆記從哪篇筆記開始？" });
  const noteOption = (name: string) =>
    chooser().getByRole("option", { name: new RegExp(`^${name}( 目前的)?$`) });
  const FILES = { "範本/每日.md": "", "範本/圖.png": "", [SETTINGS]: settingsText() };

  test("is chosen from the vault's notes, changed, and let go of", async () => {
    const { vault } = await openOn(vaultOf(FILES));
    await expect.element(templateBox()).toHaveAccessibleName("範本 不用範本，從空白開始 選擇…");
    await expect.element(noTemplate()).not.toBeInTheDocument();
    await userEvent.click(templateBox());
    await expect.element(chooser()).toBeVisible();
    // Notes only, those of days last.
    expect(textsOf("dialog[open] [role=option]")).toEqual([
      "專案/搬家",
      "範本/每日",
      "日記/2026/2026-12-23",
    ]);
    await userEvent.keyboard("每日");
    expect(textsOf("dialog[open] [role=option]")).toEqual(["範本/每日"]);
    await userEvent.keyboard("{Enter}");
    await expect.element(templateBox()).toHaveAccessibleName("範本 每日 範本 更改…");
    await expect.element(templateBox()).toHaveFocus();
    expect(stored(vault)).toEqual({
      version: 1,
      changedAt: "2026-12-23T09:00:00.000Z",
      dailyNotes: { folder: "日記", template: "範本/每日.md" },
    });
    await userEvent.click(templateBox());
    await expect.element(noteOption("範本/每日")).toMatchTextContent(/目前的/);
    await userEvent.click(noteOption("專案/搬家"));
    await expect.element(templateBox()).toHaveAccessibleName("範本 搬家 專案 更改…");
    await userEvent.click(noTemplate());
    await expect.element(templateBox()).toHaveAccessibleName("範本 不用範本，從空白開始 選擇…");
    await expect.element(templateBox()).toHaveFocus();
    expect(stored(vault)).toMatchObject({ dailyNotes: { folder: "日記" } });
    expect(vault.textOf(SETTINGS)).not.toContain("template");
  });

  test("gone from the vault is said so, and stays as it was set", async () => {
    const text = settingsText({}, { template: "範本/舊的.md" });
    const { vault } = await openOn(vaultOf({ ...FILES, [SETTINGS]: text }));
    await expect.element(templateBox()).toHaveAccessibleName("範本 舊的 範本 更改…");
    await expect.element(templateBox()).toHaveAccessibleDescription(/^找不到「範本\/舊的」/);
    expect(vault.textOf(SETTINGS)).toBe(text);
    await userEvent.click(templateBox());
    await userEvent.click(noteOption("範本/每日"));
    await expect.element(section().getByText(/找不到/)).not.toBeInTheDocument();
  });

  test("cannot be chosen while the settings cannot be read", async () => {
    await openOn(vaultOf({ [SETTINGS]: "{ 壞了" }));
    await expect.element(section().getByRole("alert")).toBeVisible();
    await expect.element(templateBox()).toBeDisabled();
  });
});

describe("a settings file that must not be written", () => {
  test.each([
    ["of a newer version", '{"version":2}', /較新版本的 Kushi/],
    ["that is not JSON", "{ 壞了", "讀不懂設定檔「.kushi/settings.json」：不是完整的 JSON"],
    ["not as it should be", '{"version":1}', "格式不對（changedAt）"],
  ])("%s says why, with nothing to change", async (_, text, why) => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: text }));
    await expect.element(section().getByRole("alert")).toMatchTextContent(why);
    await expect.element(folderBox()).toBeDisabled();
    await expect.element(letGo()).not.toBeInTheDocument();
    expect(vault.textOf(SETTINGS)).toBe(text);
  });

  test("mended, is read by 再試一次", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: "{ 壞了" }));
    await expect.element(section().getByRole("alert")).toBeVisible();
    vault.writeOutside(SETTINGS, settingsText());
    await userEvent.click(section().getByRole("button", { name: "再試一次" }));
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    await expect.element(folderBox()).toBeEnabled();
  });

  test("turned into one just as the folder is changed, is left alone, and says so", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(folderBox()).toBeEnabled();
    vault.changeBeforeNextWrite(SETTINGS, '{"version":2}');
    await choose("專案");
    await expect.element(page.getByText("設定沒有存進去。")).toBeVisible();
    await expect.element(section().getByRole("alert")).toMatchTextContent(/較新版本的 Kushi/);
    expect(vault.textOf(SETTINGS)).toBe('{"version":2}');
  });
});

describe("writing it", () => {
  test("failed, says so and shows what the file has; 再試一次 writes it", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(folderBox()).toBeEnabled();
    vault.failWrites(true);
    await choose("專案");
    await expect.element(page.getByText("設定沒有存進去。")).toBeVisible();
    await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
    vault.failWrites(false);
    await userEvent.click(page.getByRole("button", { name: "再試一次" }));
    await expect.element(folderBox()).toHaveAccessibleName("目錄 專案 更改…");
    await expect.element(page.getByText("設定沒有存進去。")).not.toBeInTheDocument();
    expect(stored(vault)).toMatchObject({ dailyNotes: { folder: "專案" } });
  });

  test("after another tab changed it, keeps what that one wrote besides", async () => {
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(folderBox()).toBeEnabled();
    vault.changeBeforeNextWrite(
      SETTINGS,
      settingsText({ changedAt: "2026-12-23T10:00:00.000Z" }, { weekly: "每週.md" }),
    );
    await choose("專案");
    await expect.element(folderBox()).toHaveAccessibleName("目錄 專案 更改…");
    expect(stored(vault)).toMatchObject({
      // Later than the other's, whose clock is ahead.
      changedAt: "2026-12-23T10:00:00.001Z",
      dailyNotes: { folder: "專案", weekly: "每週.md" },
    });
  });
});

test("the first write failed on a real folder leaves no file behind, and goes through again", async () => {
  const root = await navigator.storage.getDirectory();
  const folder = await root.getDirectoryHandle("settings-first-write", { create: true });
  const failing = vi
    .spyOn(FileSystemFileHandle.prototype, "createWritable")
    .mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
  try {
    const clock = createManualClock(NOW);
    const notices = createNotices(clock);
    const vault = fileSystemVault(folder);
    const settings = createVaultSettings({ vault, clock, notices });
    await settings.setDailyNotesFolder(notePath("日記"));
    expect(notices.list().map(({ text }) => text)).toEqual(["設定沒有存進去。"]);
    await settings.read();
    expect(settings.getSnapshot()).toEqual({
      dailyNotesFolder: undefined,
      subfolders: "none",
      template: undefined,
      taskFolder: undefined,
      taskTemplate: undefined,
      publishing: noPublishing,
      maxEdge: 2560,
      weekStartsOn: "sunday",
      off: undefined,
    });
    await settings.setDailyNotesFolder(notePath("日記"));
    expect(notices.list()).toEqual([]);
    expect(settings.getSnapshot().dailyNotesFolder).toBe("日記");
  } finally {
    failing.mockRestore();
    await root.removeEntry("settings-first-write", { recursive: true });
  }
});

test("two tabs on one folder, both writing at once, end with one of the two, whole, in both", async () => {
  const root = await navigator.storage.getDirectory();
  const folder = await root.getDirectoryHandle("settings-two-tabs", { create: true });
  try {
    const tabs = [9, 10].map((hour) => {
      const clock = createManualClock(new Date(2026, 11, 23, hour));
      const notices = createNotices(clock);
      return {
        notices,
        settings: createVaultSettings({ vault: fileSystemVault(folder), clock, notices }),
      };
    });
    for (const round of ["一", "二", "三"]) {
      await Promise.all(
        tabs.map(({ settings }, tab) =>
          settings.setDailyNotesFolder(notePath(`${round}/分頁${tab}`)),
        ),
      );
      await Promise.all(tabs.map(({ settings }) => settings.read()));
      const [one, other] = tabs.map(({ settings }) => settings.getSnapshot().dailyNotesFolder);
      expect([`${round}/分頁0`, `${round}/分頁1`]).toContain(one);
      expect(other).toBe(one);
    }
    expect(tabs.flatMap(({ notices }) => notices.list())).toEqual([]);
  } finally {
    await root.removeEntry("settings-two-tabs", { recursive: true });
  }
});

test("on a Kushi server's vault, it is written there", async () => {
  const server = createMemoryServerVault({ files: { "日記/a.md": "" } });
  await renderApp(
    "/settings",
    fakeVaultSource({
      start: { _tag: "Ready", ...kushiServerAdapter("日記本", server, { copyMark }) },
    }),
    { clock: createManualClock(NOW) },
  );
  await expect.element(folderBox()).toHaveAccessibleName("目錄 還沒選 選擇…");
  await choose("日記");
  await expect.element(folderBox()).toHaveAccessibleName("目錄 日記 更改…");
  await expect
    .poll(async () => {
      const file = await server.read(notePath(SETTINGS));
      return file._tag === "Ok" ? new TextDecoder().decode(file.value.content) : "";
    })
    .toContain('"folder": "日記"');
});

test.runIf(inChromium)(
  "on a phone it is chosen too, all there is to tap at least 44px",
  async () => {
    await emulateTouchScreen();
    await showOnPhone(320, 640);
    const { vault } = await openOn(vaultOf({ [SETTINGS]: settingsText() }));
    await expect.element(letGo()).toBeInTheDocument();
    const large = (selector: string) => {
      const all = [...document.querySelectorAll(selector)];
      expect(all.length).toBeGreaterThan(1);
      for (const each of all) {
        const { width, height } = each.getBoundingClientRect();
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
      }
    };
    large(".settings-page button");
    large(".settings-option");
    await userEvent.click(section().getByRole("radio", { name: "依年月" }));
    await expect
      .element(section().getByText(/^今天的筆記/))
      .toMatchTextContent("今天的筆記在 日記/2026/2026-12-23.md");
    expect(stored(vault)).toMatchObject({ dailyNotes: { subfolders: "month" } });
    await userEvent.click(folderBox());
    await expect.element(option("專案")).toBeVisible();
    // The sheet says what is chosen, clear of the box.
    const [title, filter] = [".bottom-sheet-title", "input"].map((part) =>
      document.querySelector(`dialog[open] ${part}`)?.getBoundingClientRect(),
    );
    expect(title?.width).toBeGreaterThan(100);
    expect(filter?.top).toBeGreaterThanOrEqual((title?.bottom ?? Infinity) + 8);
    large("dialog[open] :is([role=option], button, input)");
    await userEvent.click(option("專案"));
    await expect.element(folderBox()).toHaveAccessibleName("目錄 專案 更改…");
    expect(stored(vault)).toMatchObject({ dailyNotes: { folder: "專案" } });
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
  },
);
