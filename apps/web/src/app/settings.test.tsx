// The settings page (設定頁, Settings in docs/design-system.md), for a folder
// on this computer and for a vault on a Kushi server.
import { afterEach, beforeEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { ok, panic } from "@kushi/core/lib/result/index.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  addressOf,
  chooseInVaultMenu,
  emulateTouchScreen,
  renderApp,
  showOnPhone,
  textsOf,
  unmountApps,
  runInPalette,
} from "./testing.tsx";
import { fakeServiceWorker } from "./update/fake-service-worker.ts";
import { runningBuild } from "./update/running-build.ts";
import { createUpdater } from "./update/updater.ts";
import { copyMark } from "./vault/file-names.ts";

afterEach(() => {
  unmountApps();
  delete document.documentElement.dataset["theme"];
});

const files = { "a.md": "# 甲\n" };
const onThisComputer = () =>
  fakeVaultSource({
    start: { _tag: "Ready", vault: createMemoryVault({ name: "日記本", files }) },
  });
const onServer = () =>
  fakeVaultSource({
    start: {
      _tag: "Ready",
      ...kushiServerAdapter("日記本", createMemoryServerVault({ files }), {
        copyMark,
        server: "https://notes.example",
        vaultId: "vault-1",
      }),
    },
  });

const title = () => page.getByRole("heading", { name: "設定", level: 1 });
const topBar = () => page.getByRole("banner");

describe("opening the settings page", () => {
  test("設定… in the vault menu opens it in the main area, and back is the note again", async () => {
    const { router } = await renderApp("/n/a.md", onServer());
    await expect.element(page.getByRole("heading", { name: "a", level: 1 })).toBeVisible();
    await chooseInVaultMenu("設定…");
    await expect.poll(() => addressOf(router)).toBe("/settings");
    await expect
      .element(page.getByRole("main").getByRole("heading", { level: 1 }))
      .toHaveTextContent("設定");
    await expect.element(topBar().getByText("設定", { exact: true })).toBeVisible();
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/n/a.md");
    await expect.element(page.getByRole("heading", { name: "a", level: 1 })).toBeVisible();
  });

  test("設定 in the command palette opens it while typing, the sidebar closed, its top bar shown", async () => {
    const { router } = await renderApp("/n/a.md", onThisComputer());
    await expect.poll(() => document.querySelector(".kushi-line")?.textContent).toContain("甲");
    await userEvent.click(page.getByRole("button", { name: "側欄" }));
    (document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor")).focus();
    await userEvent.keyboard("乙");
    await expect.element(topBar()).toHaveAttribute("data-immersed", "true");
    await runInPalette("設定");
    await expect.poll(() => addressOf(router)).toBe("/settings");
    await expect.element(title()).toBeVisible();
    await expect.element(topBar()).toHaveAttribute("data-immersed", "false");
  });
});

const theme = (name: string) =>
  page.getByRole("radiogroup", { name: "外觀" }).getByRole("radio", { name, exact: true });
const LIGHT_PAPER = "rgb(237, 235, 231)";
const DARK_PAPER = "rgb(38, 38, 38)";
const paper = () => getComputedStyle(document.body).backgroundColor;

/** The system switches to `scheme`, until the test is over. Chromium only. */
const systemTurns = async (scheme: "light" | "dark") => {
  const tell = (value: string) =>
    cdp().send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value }],
    });
  onTestFinished(async () => {
    await tell("");
  });
  await tell(scheme);
};

describe("外觀", () => {
  test("applies at once, and is still chosen the next time the app opens", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(theme("跟隨系統")).toBeChecked();
    await userEvent.click(page.getByText("深色", { exact: true }));
    await expect.element(theme("深色")).toBeChecked();
    expect(paper()).toBe(DARK_PAPER);
    expect(localStorage.getItem("kushi-theme")).toBe("dark");

    // As index.html does with what is stored, before the app starts.
    unmountApps();
    document.documentElement.dataset["theme"] = localStorage.getItem("kushi-theme") ?? "";
    await renderApp("/settings", onThisComputer());
    await expect.element(theme("深色")).toBeChecked();
    expect(paper()).toBe(DARK_PAPER);
  });

  test.runIf(inChromium)(
    "淺色 stays when the system, light too, turns dark; 跟隨系統 follows it",
    async () => {
      await systemTurns("light");
      await renderApp("/settings", onThisComputer());
      await userEvent.click(page.getByText("淺色", { exact: true }));
      await systemTurns("dark");
      await expect.element(theme("淺色")).toBeChecked();
      expect(paper()).toBe(LIGHT_PAPER);

      await userEvent.click(page.getByText("跟隨系統", { exact: true }));
      expect(localStorage.getItem("kushi-theme")).toBeNull();
      await expect.poll(paper).toBe(DARK_PAPER);
      await systemTurns("light");
      await expect.poll(paper).toBe(LIGHT_PAPER);
      await expect.element(theme("跟隨系統")).toBeChecked();
    },
  );

  test("says what the command 深色 made of it", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(theme("跟隨系統")).toBeChecked();
    await runInPalette("深色");
    await expect.element(theme("深色")).toBeChecked();
    // Back to the system's theme, which the command then follows.
    await runInPalette("深色");
    await expect.element(theme("跟隨系統")).toBeChecked();
  });

  test("chosen in another tab, applies in this one too, whatever page is open", async () => {
    await renderApp("/n/a.md", onThisComputer());
    await expect.element(page.getByRole("heading", { name: "a", level: 1 })).toBeVisible();
    // What the browser tells this tab once the other one has stored it.
    localStorage.setItem("kushi-theme", "dark");
    window.dispatchEvent(new StorageEvent("storage", { key: "kushi-theme", newValue: "dark" }));
    await expect.poll(paper).toBe(DARK_PAPER);
  });

  test("is one Tab stop, chosen in with the arrows, the focus drawn", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(theme("跟隨系統")).toBeVisible();
    theme("跟隨系統").element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(theme("淺色")).toBeChecked();
    await expect.element(theme("淺色")).toHaveFocus();
    const drawn = theme("淺色").element().closest("label") ?? panic("no label");
    expect(getComputedStyle(drawn).outlineStyle).toBe("solid");
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(theme("深色")).toBeChecked();
    expect(paper()).toBe(DARK_PAPER);
    await userEvent.keyboard("{Tab}");
    const group = theme("深色").element().closest('[role="radiogroup"]') ?? panic("no group");
    expect(group.contains(document.activeElement)).toBe(false);
  });
});

describe("離線存取", () => {
  const change = () => page.getByRole("button", { name: /^離線存取/ });
  const dialog = () => page.getByRole("dialog", { name: "在這台裝置上，「日記本」要存多少？" });

  test("says what this device keeps, and what 更改… changed it to; 取消 leaves it", async () => {
    await renderApp("/settings", onServer());
    await expect.element(change()).toHaveAccessibleName("離線存取 只存看過的筆記 更改…");
    await userEvent.click(change());
    await expect.element(dialog()).toBeVisible();
    await userEvent.click(page.getByRole("radio", { name: /^在這個瀏覽器存下全部筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "取消" }));
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(change()).toHaveAccessibleName("離線存取 只存看過的筆記 更改…");
    await expect.element(change()).toHaveFocus();

    await userEvent.click(change());
    await userEvent.click(page.getByRole("radio", { name: /^在這個瀏覽器存下全部筆記/ }));
    await userEvent.click(page.getByRole("button", { name: "套用" }));
    await expect.element(change()).toHaveAccessibleName("離線存取 在這個瀏覽器存下全部筆記 更改…");
  });
});

test("the account page's link leads to the server the open vault is on", async () => {
  await renderApp("/settings", onServer());
  const link = page.getByRole("link", { name: "打開帳號頁" });
  await expect
    .element(link)
    .toHaveAttribute("href", "https://notes.example/account?ui_locales=zh-Hant");
  await expect.element(link).toHaveAttribute("target", "_blank");
});

test("the server is told the interface's language, for its page to be in it too", async () => {
  await showIn("ja");
  await renderApp("/settings", onServer());
  const link = page.getByRole("link", { name: "アカウントページを開く" });
  await expect.element(link).toHaveAttribute("href", "https://notes.example/account?ui_locales=ja");
});

describe("關於", () => {
  const about = () => page.getByRole("region", { name: "關於" });
  const button = (name: string) => about().getByRole("button", { name, exact: true });

  test("has the version, 檢查更新 and 強制重設, checking as the page opens", async () => {
    const serviceWorker = fakeServiceWorker();
    const updater = createUpdater({
      serviceWorker: serviceWorker.port,
      fetchLatestCommit: async () => ok("def5678"),
    });
    await renderApp("/settings", onThisComputer(), { updater });
    await expect.element(about().getByText(`目前版本 ${runningBuild.commit}`)).toBeVisible();
    await expect.element(about().getByText("最新版 def5678，下載中…")).toBeVisible();
    const checks = serviceWorker.updateChecks();
    expect(checks).toBeGreaterThan(0);
    await userEvent.click(button("檢查更新"));
    await expect.poll(() => serviceWorker.updateChecks()).toBe(checks + 1);
    await userEvent.click(button("強制重設"));
    await expect.element(button("清除並重新載入")).toBeVisible();
    await userEvent.click(button("取消"));
    await expect.element(button("強制重設")).toBeVisible();
  });
});

describe("操作方式", () => {
  const pointing = (name: string) =>
    page.getByRole("radiogroup", { name: "操作方式" }).getByRole("radio", { name, exact: true });
  const choose = (name: string) => userEvent.click(pointing(name));
  const height = () =>
    (document.querySelector(".sidebar-entry") ?? panic("no entry")).getBoundingClientRect().height;
  /** What the browser tells this tab once another one has stored `choice`. */
  const storedElsewhere = (choice: "touch" | "mouse" | null) => {
    if (choice === null) localStorage.removeItem("kushi-pointing");
    else localStorage.setItem("kushi-pointing", choice);
    window.dispatchEvent(new StorageEvent("storage", { key: "kushi-pointing", newValue: choice }));
  };
  afterEach(() => storedElsewhere(null));

  test("觸控 makes what is tapped large at once, and is kept; 自動 follows the browser again", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(pointing("自動")).toBeChecked();
    expect(height()).toBeLessThan(44);
    await choose("觸控");
    await expect.element(pointing("觸控")).toBeChecked();
    await expect.poll(height).toBeGreaterThanOrEqual(44);
    expect(localStorage.getItem("kushi-pointing")).toBe("touch");
    unmountApps();
    await renderApp("/settings", onThisComputer());
    await expect.element(pointing("觸控")).toBeChecked();
    expect(height()).toBeGreaterThanOrEqual(44);
    await choose("自動");
    await expect.poll(height).toBeLessThan(44);
    expect(localStorage.getItem("kushi-pointing")).toBeNull();
  });

  test.runIf(inChromium)("滑鼠 keeps the usual sizes on a touch screen", async () => {
    await emulateTouchScreen();
    await renderApp("/settings", onThisComputer());
    expect(height()).toBeGreaterThanOrEqual(44);
    await choose("滑鼠");
    await expect.poll(height).toBeLessThan(44);
  });

  test("chosen in another tab, applies in this one too", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(pointing("自動")).toBeChecked();
    storedElsewhere("touch");
    await expect.element(pointing("觸控")).toBeChecked();
    await expect.poll(height).toBeGreaterThanOrEqual(44);
  });
});

describe("what is there", () => {
  const sections = () => textsOf(".settings-page h2");
  const rows = () => textsOf(".settings-page h3");

  test("for a vault on a server, all of it", async () => {
    await renderApp("/settings", onServer());
    await expect.element(title()).toBeVisible();
    expect(sections()).toEqual([
      "每日筆記",
      "任務的目錄",
      "圖片",
      "日、週、月",
      "這台裝置",
      "Kushi 伺服器",
      "關於",
    ]);
    expect(rows()).toEqual([
      "目錄",
      "子目錄",
      "範本",
      "放在哪裡",
      "主筆記的範本",
      "轉成 WebP 時的大小",
      "一週從哪天開始",
      "外觀",
      "操作方式",
      "語言",
      "離線存取",
      "帳號",
      "版本",
    ]);
    await expect.element(page.getByText("只影響這台裝置，不會同步。")).toBeVisible();
  });

  test("for a vault on this computer, no 離線存取 nor server", async () => {
    await renderApp("/settings", onThisComputer());
    await expect.element(title()).toBeVisible();
    expect(sections()).toEqual([
      "每日筆記",
      "任務的目錄",
      "圖片",
      "日、週、月",
      "這台裝置",
      "關於",
    ]);
    expect(rows()).toEqual([
      "目錄",
      "子目錄",
      "範本",
      "放在哪裡",
      "主筆記的範本",
      "轉成 WebP 時的大小",
      "一週從哪天開始",
      "外觀",
      "操作方式",
      "語言",
      "版本",
    ]);
  });
});

describe("in the phone layout", () => {
  beforeEach(() => showOnPhone());

  test("設定… in the sheet opens it; ‹ and the system's back leave it", async () => {
    const { router } = await renderApp("/", onServer());
    const open = async () => {
      await userEvent.click(page.getByRole("button", { name: "日記本", exact: true }));
      await userEvent.click(page.getByRole("menuitem", { name: "設定…" }));
      await expect.poll(() => addressOf(router)).toBe("/settings");
    };
    await open();
    await expect.element(topBar().getByText("設定", { exact: true })).toBeVisible();
    await expect.element(title()).toHaveFocus();
    await userEvent.click(page.getByRole("button", { name: "回到清單" }));
    await expect.poll(() => addressOf(router)).toBe("/");
    await open();
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/");
  });

  test.runIf(inChromium)("everything to tap is at least 44px, at 320px too", async () => {
    await emulateTouchScreen();
    await showOnPhone(320, 640);
    await renderApp("/settings", onServer());
    await expect.element(title()).toBeInTheDocument();
    const toTap = [
      ...document.querySelectorAll(".settings-page :is(label, button, a), .top-bar-button"),
    ];
    // The daily notes' folder, three rules and template, five sizes of a WebP, two days weeks start on, three themes, three ways to point, the language, 離線存取, the account page, 檢查更新, 強制重設 and ‹.
    expect(toTap).toHaveLength(26);
    for (const each of toTap) {
      const { width, height } = each.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
  });
});
