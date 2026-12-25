// The interface's language (介面語言) on the settings page: choosing it, and
// the page in each of them.
import { LANGUAGE_KEY, TRANSLATIONS_CACHE, translationFiles } from "virtual:kushi-translations";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createMemoryServerVault } from "@kushi/core/sync/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { kushiServerAdapter } from "../adapters/kushi-server-vault.ts";
import { drawnFonts, inChromium } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { addressOf, renderApp, showOnPhone, unmountApps } from "./testing.tsx";
import { copyMark } from "./vault/file-names.ts";

beforeEach(() => caches.delete(TRANSLATIONS_CACHE));
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const files = { "a.md": "# 甲\n" };
const onThisComputer = () =>
  fakeVaultSource({
    start: { _tag: "Ready", vault: createMemoryVault({ name: "Notes", files }) },
  });
const onServer = () =>
  fakeVaultSource({
    start: {
      _tag: "Ready",
      ...kushiServerAdapter("Notes", createMemoryServerVault({ files }), {
        copyMark,
        server: "https://notes.example",
        vaultId: "vault-1",
      }),
    },
  });

const setting = () => page.getByRole("button", { name: /^語言/ });
const dialog = () => page.getByRole("dialog", { name: "Kushi 要用哪種語言？" });
const option = (name: string) => dialog().getByRole("radio", { name: new RegExp(`^${name}`) });
const apply = () => dialog().getByRole("button", { name: "套用" });

/** The settings page, its language dialog open; `reload` stands in for loading the page again. */
const openDialog = async () => {
  const reload = vi.fn<() => void>();
  await renderApp("/settings", onThisComputer(), { reload });
  await userEvent.click(setting());
  await expect.element(dialog()).toBeVisible();
  return { reload };
};

describe("changing the language", () => {
  test("downloads it, remembers it on this device and loads the page again; then it is what is chosen", async () => {
    const { reload } = await openDialog();
    await expect.element(option("跟隨瀏覽器")).toBeChecked();
    expect(dialog().getByRole("radio").elements()).toHaveLength(4);
    await userEvent.click(option("日本語"));
    expect(reload).not.toHaveBeenCalled();
    await userEvent.click(apply());
    await expect.poll(() => reload.mock.calls.length).toBe(1);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe("ja");
    // There when the page loads again, offline too.
    expect(await caches.match(translationFiles.ja ?? "")).toBeDefined();

    unmountApps();
    await showIn("ja");
    await renderApp("/settings", onThisComputer());
    await expect
      .element(page.getByRole("button", { name: /^言語/ }))
      .toHaveAccessibleName("言語 日本語 変更…");
  });

  test("offline, a language not on this device is not chosen: it says why, and can be tried again", async () => {
    const { reload } = await openDialog();
    const offline = vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
    await userEvent.click(option("日本語"));
    await userEvent.click(apply());
    await expect
      .element(dialog().getByRole("status"))
      .toMatchTextContent(/^沒辦法下載日本語：現在離線，或連不到伺服器。語言沒有改變/);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
    expect(reload).not.toHaveBeenCalled();

    offline.mockRestore();
    await userEvent.click(apply());
    await expect.poll(() => reload.mock.calls.length).toBe(1);
  });

  test("offline, one that is on this device can be chosen", async () => {
    const { reload } = await openDialog();
    const cache = await caches.open(TRANSLATIONS_CACHE);
    await cache.put(translationFiles.ja ?? "", Response.json({}));
    vi.spyOn(window, "fetch").mockRejectedValue(new TypeError("offline"));
    await userEvent.click(option("日本語"));
    await userEvent.click(apply());
    await expect.poll(() => reload.mock.calls.length).toBe(1);
  });

  test("says to update when the server has only a newer version's", async () => {
    const { reload } = await openDialog();
    vi.spyOn(window, "fetch").mockResolvedValue(new Response("<!doctype html>"));
    await userEvent.click(option("日本語"));
    await userEvent.click(apply());
    await expect
      .element(dialog().getByRole("status"))
      .toMatchTextContent(/^這個版本的 Kushi 已經下載不到日本語。/);
    expect(reload).not.toHaveBeenCalled();
  });

  test("called off while it downloads, changes nothing once that is done", async () => {
    const { reload } = await openDialog();
    const coming = Promise.withResolvers<Response>();
    vi.spyOn(window, "fetch").mockReturnValue(coming.promise);
    await userEvent.click(option("日本語"));
    await userEvent.click(apply());
    await expect.element(dialog().getByRole("button", { name: "下載中…" })).toBeDisabled();
    await userEvent.click(dialog().getByRole("button", { name: "取消" }));
    await expect.element(dialog()).not.toBeInTheDocument();
    coming.resolve(Response.json({}));
    await expect
      .poll(async () => (await caches.match(translationFiles.ja ?? "")) !== undefined)
      .toBe(true);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  test("to the same one, by name or by the browser, only remembers it", async () => {
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["zh-CN", "en"]);
    const { reload } = await openDialog();
    await expect.element(dialog().getByText("現在是繁體中文。")).toBeVisible();
    await userEvent.click(option("繁體中文"));
    await userEvent.click(apply());
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(setting()).toHaveAccessibleName("語言 繁體中文 更改…");
    expect(localStorage.getItem(LANGUAGE_KEY)).toBe("zh-Hant");

    await userEvent.click(setting());
    await userEvent.click(option("跟隨瀏覽器"));
    await userEvent.click(apply());
    await expect.element(setting()).toHaveAccessibleName("語言 跟隨瀏覽器 更改…");
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a note typed in just before", () => {
  /** A note typed in, not written yet, and then the language dialog. */
  const typeAndOpenDialog = async (canWrite: boolean) => {
    const vault = createMemoryVault({ name: "Notes", files });
    const reload = vi.fn<() => void>();
    const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
    const { router } = await renderApp("/n/a.md", source, { reload, clock: createManualClock() });
    await expect.poll(() => document.querySelector(".kushi-line")?.textContent).toContain("甲");
    (document.querySelector<HTMLElement>(".kushi-editor-text") ?? panic("no editor")).focus();
    if (!canWrite) vault.failWrites(true);
    await userEvent.keyboard("乙");
    await router.navigate({ to: "/settings" });
    await expect.poll(() => addressOf(router)).toBe("/settings");
    await userEvent.click(setting());
    await userEvent.click(option("日本語"));
    await userEvent.click(apply());
    return { vault, reload };
  };

  test("is written before the page loads again", async () => {
    const { vault, reload } = await typeAndOpenDialog(true);
    await expect.poll(() => reload.mock.calls.length).toBe(1);
    expect(vault.textOf("a.md")).toContain("乙");
  });

  test("that cannot be written keeps the page, and the language, as they are", async () => {
    const { reload } = await typeAndOpenDialog(false);
    await expect
      .element(dialog().getByRole("status"))
      .toMatchTextContent(/^有修改還沒存好，所以語言沒有改變。/);
    expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});

/** Every text there is in `element`, those only read out too. */
const textsIn = (element: Element): string =>
  [
    element.textContent,
    ...[element, ...element.querySelectorAll("*")].flatMap((each) =>
      ["aria-label", "title", "placeholder"].map((name) => each.getAttribute(name) ?? ""),
    ),
  ].join("\n");

const settingsPage = () => document.querySelector(".settings-page") ?? panic("no settings page");
const openedDialog = () => document.querySelector("dialog[open]") ?? panic("no dialog");

/** The setting's or the row's button that starts with each name, in each language. */
const DIALOGS: Readonly<Record<"en" | "ja", readonly string[]>> = {
  en: ["Folder", "Template", "Location", "Main note template", "Offline access", "Language"],
  ja: [
    "フォルダ",
    "テンプレート",
    "保存場所",
    "メインノートのテンプレート",
    "オフラインアクセス",
    "言語",
  ],
};

describe("the settings page", () => {
  test.each([
    // No Chinese character nor kana; the languages are in their own words everywhere.
    ["en", "Settings", /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}「」。、，]/u],
    // Nothing only Chinese is written with.
    ["ja", "設定", /[這麼嗎為從儲檔錄裝還沒檢查擇]|筆記|，/u],
  ] as const)("in %s is all in it, its dialogs too", async (language, title, foreign) => {
    await showIn(language);
    await renderApp("/settings", onServer());
    await expect
      .element(page.getByRole("main").getByRole("heading", { level: 1 }))
      .toHaveTextContent(title);
    expect(document.querySelector(".breadcrumb")?.textContent).toBe(title);
    expect(settingsPage().querySelectorAll("h3").length).toBeGreaterThan(9);
    expect(textsIn(settingsPage())).not.toMatch(foreign);
    for (const name of DIALOGS[language]) {
      const opener = page.getByRole("main").getByRole("button", { name: new RegExp(`^${name}`) });
      await userEvent.click(opener.first());
      await expect.element(page.getByRole("dialog")).toBeVisible();
      const texts = textsIn(openedDialog()).replace("繁體中文", "").replace("日本語", "");
      expect(texts.length).toBeGreaterThan(10);
      expect(texts).not.toMatch(foreign);
      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    }
  });

  test.each(["en", "ja"] as const)("in %s fits a phone 320px wide", async (language) => {
    await showOnPhone(320, 640);
    await showIn(language);
    await renderApp("/settings", onServer());
    await expect
      .element(page.getByRole("main").getByRole("heading", { level: 1 }))
      .toBeInTheDocument();
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
    const cut = [...settingsPage().querySelectorAll("button, label, a, h2, h3, p")].filter(
      ({ scrollWidth, clientWidth }) => scrollWidth > clientWidth + 1,
    );
    expect(cut.map((each) => each.textContent)).toEqual([]);
  });

  test.runIf(inChromium)("in Japanese draws 直 and 骨 as Japan does, and notes too", async () => {
    const drawn = async (language: Language) => {
      await showIn(language);
      const text = document.createElement("p");
      text.textContent = "直骨";
      const fonts: string[][] = [];
      document.body.append(text);
      for (const font of ["--ui-body", "--note-body", "--note-code", "--font-serif"]) {
        text.style.font = font === "--font-serif" ? "16px var(--font-serif)" : `var(${font})`;
        await document.fonts.load(getComputedStyle(text).font, "直骨");
        fonts.push([...(await drawnFonts("直骨"))]);
      }
      text.remove();
      return fonts.flat();
    };
    expect((await drawn("ja")).every((font) => font.includes("JP"))).toBe(true);
    expect((await drawn("zh-Hant")).every((font) => font.includes("TC"))).toBe(true);
    expect((await drawn("en")).every((font) => font.includes("TC"))).toBe(true);
  });
});
