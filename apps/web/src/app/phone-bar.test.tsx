import { beforeEach, afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import {
  addressOf,
  canBeTapped,
  openVaultOf,
  renderApp,
  runInPalette,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  showSafeAreas,
  textsOf,
  unmountApps,
} from "./testing.tsx";

// Which buttons a page has, and what 更多 lists of the commands, is tested in
// Node (core/phone in @kushi/core). Here is that the app says which page it
// is, and that they float clear of all else.

beforeEach(() => showOnPhone());
afterEach(unmountApps);

const bar = () => page.getByRole("navigation", { name: "主要按鈕" });
const more = () => bar().getByRole("button", { name: "更多" });
const sheet = () => page.getByRole("dialog", { name: "更多" });
const item = (name: string) => sheet().getByRole("menuitem", { name, exact: true });
/** What the items are called, without the shortcuts after them, which a phone does not show. */
const items = () =>
  Array.from(document.querySelectorAll("dialog[open] [role=menuitem]")).map((each) =>
    Array.from(each.childNodes, (part) => (part instanceof Text ? part.data : "")).join(""),
  );
const boxOf = (target: { element: () => Element }) => target.element().getBoundingClientRect();
const openMore = async () => {
  await userEvent.click(more());
  await expect.element(sheet()).toBeVisible();
};

describe("the buttons at the bottom of a phone", () => {
  test.each([
    ["the list page", "/", ["今天", "任務", "搜尋", "新增", "更多"]],
    ["a folder page", "/f/專案", ["今天", "任務", "搜尋", "新增", "更多"]],
    ["the task page", "/tasks", ["今天", "任務", "搜尋", "新增", "更多"]],
    ["the settings", "/settings", ["今天", "任務", "搜尋", "更多"]],
    ["a note", "/n/專案/搬家.md", ["今天", "大綱", "搜尋", "更多"]],
    ["a note that is not there", "/n/沒有.md", ["今天", "任務", "搜尋", "更多"]],
    ["a canvas", "/n/白板.canvas", ["今天", "找卡片", "搜尋", "更多"]],
  ])("of %s", async (_page, path, buttons) => {
    await openVaultOf(["專案/搬家.md", "白板.canvas"], path);
    await expect.poll(() => textsOf(".phone-bar-button")).toEqual(buttons);
  });

  test("lead from page to page, and the one of the page shown is current", async () => {
    const { router } = await openVaultOf(["想法.md"], "/settings");
    await userEvent.click(bar().getByRole("link", { name: "任務" }));
    await expect.poll(() => addressOf(router)).toBe("/tasks");
    await expect
      .element(bar().getByRole("link", { name: "任務" }))
      .toHaveAttribute("aria-current", "page");
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveFocus();
    await userEvent.click(bar().getByRole("link", { name: "今天" }));
    await expect
      .element(bar().getByRole("link", { name: "今天" }))
      .toHaveAttribute("aria-current", "page");
    await userEvent.click(bar().getByRole("button", { name: "搜尋" }));
    await expect.element(page.getByRole("combobox", { name: "筆記名稱" })).toHaveFocus();
  });

  test("float over the home bar, each large enough for a finger, and go under a keyboard", async () => {
    showSafeAreas({ top: 47, bottom: 34 });
    await openVaultOf(["想法.md"], "/n/想法.md");
    await expect.element(bar()).toBeVisible();
    expect(boxOf(bar())).toMatchObject({ left: 20, right: 370, bottom: 844 - 34 - 20 });
    for (const button of document.querySelectorAll(".phone-bar-button")) {
      const { width, height } = button.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(page.getByRole("main").getByText("原本的"));
    await showKeyboard(420);
    expect(bar().query()).toBeNull();
    await showKeyboard(844);
    await expect.element(bar()).toBeVisible();
  });

  test("leave the last line of a note and the words marked in it to be seen", async () => {
    const files = { "想法.md": `${"今天去學校，明天去學校。\n\n".repeat(40)}最後一行` };
    const vault = createMemoryVault({ name: "筆記庫", files });
    await renderApp("/n/想法.md", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await expect.element(page.getByText("最後一行")).toBeInTheDocument();
    const last = page.getByText("最後一行");
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(boxOf(last).bottom).toBeLessThanOrEqual(boxOf(bar()).top);
    await openMore();
    await userEvent.click(item("標出重複的字詞"));
    const words = page.getByRole("region", { name: "重複的字詞" });
    await expect.element(words).toBeVisible();
    await expect.poll(() => boxOf(words).bottom).toBe(boxOf(bar()).top - 8);
    // The text fades out from over them, and under them.
    const fade = getComputedStyle(bar().element(), "::before");
    expect(boxOf(bar()).top + Number.parseFloat(fade.top)).toBeLessThan(boxOf(words).top);
    expect(Number(getComputedStyle(words.element()).zIndex)).toBeGreaterThan(
      Number(getComputedStyle(bar().element()).zIndex),
    );
    window.scrollTo(0, document.documentElement.scrollHeight);
    await expect.poll(() => boxOf(last).bottom).toBeLessThanOrEqual(boxOf(words).top);
  });

  test("have the text beside them fade out, which can be tapped all the same", async () => {
    const files = { "想法.md": "今天去學校。\n\n".repeat(60) };
    const vault = createMemoryVault({ name: "筆記庫", files });
    await renderApp("/n/想法.md", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await expect.element(bar()).toBeVisible();
    await expect.element(page.getByText("今天去學校。").first()).toBeVisible();
    const { top, bottom } = boxOf(bar());
    const fade = getComputedStyle(bar().element(), "::before");
    expect(fade.backgroundImage).toContain("linear-gradient");
    // From over them to the very bottom of the window, as wide as it is.
    expect(Number.parseFloat(fade.width)).toBe(390);
    expect(Number.parseFloat(fade.height)).toBeGreaterThan(844 - top);
    for (const y of [top - 10, bottom + 10]) {
      const tapped = document.elementFromPoint(195, y) ?? panic("nothing is there");
      expect(bar().element().contains(tapped)).toBe(false);
    }
  });

  test("have notices over what fades around them", async () => {
    const files = { "白板.canvas": '{"nodes":[],"edges":[]}' };
    const vault = createMemoryVault({ name: "筆記庫", files });
    await renderApp("/n/白板.canvas", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    // An empty canvas has no cards to find, which a notice says.
    await expect.poll(() => document.querySelector(".canvas-pane")).not.toBeNull();
    // Playwright does not click what is aria-disabled.
    await userEvent.click(bar().getByRole("button", { name: "找卡片" }), { force: true });
    await expect.poll(() => document.querySelector(".notice-area .notice")).not.toBeNull();
    const notices = document.querySelector(".notice-area") ?? panic("there are no notices");
    expect(Number(getComputedStyle(notices).zIndex)).toBeGreaterThan(
      Number(getComputedStyle(bar().element()).zIndex),
    );
  });

  test("have nothing fade on a canvas, which goes on under them", async () => {
    const files = { "白板.canvas": '{"nodes":[],"edges":[]}' };
    const vault = createMemoryVault({ name: "筆記庫", files });
    await renderApp("/n/白板.canvas", fakeVaultSource({ start: { _tag: "Ready", vault } }));
    await expect.element(bar().getByRole("button", { name: "找卡片" })).toBeVisible();
    await expect.poll(() => document.querySelector(".canvas-pane")).not.toBeNull();
    expect(getComputedStyle(bar().element(), "::before").display).toBe("none");
  });

  test("are not there on a computer, and come as the window gets narrow", async () => {
    await showOnComputer();
    await openVaultOf(["想法.md"], "/n/想法.md");
    await expect.element(page.getByRole("button", { name: "這篇筆記的選單" })).toBeVisible();
    expect(bar().query()).toBeNull();
    await showOnPhone();
    await expect.element(bar()).toBeVisible();
    expect(page.getByRole("button", { name: "這篇筆記的選單" }).query()).toBeNull();
  });
});

describe("更多", () => {
  test("lists what is done to the note, where to go and every other command there is", async () => {
    const { router } = await openVaultOf(["想法.md"], "/n/想法.md");
    await openMore();
    expect(items()).toEqual([
      ...["標出重複的字詞", "改名", "搬移到…", "列印…", "刪除"],
      ...["任務", "一週", "一個月", "瀏覽目錄", "設定…"],
      ...["命令面板", "新增筆記", "新增任務", "切換筆記庫…", "標記問題…", "深色", "版本"],
    ]);
    await expect.element(sheet().getByText("想法", { exact: true })).toBeVisible();
    await expect.element(sheet().getByText("前往", { exact: true })).toBeVisible();
    await expect.element(sheet().getByText(/^\d+ 字/)).toBeVisible();
    for (const each of document.querySelectorAll("dialog[open] [role=menuitem]")) {
      expect(each.querySelector("svg")).not.toBeNull();
    }
    await userEvent.click(item("瀏覽目錄"));
    await expect.poll(() => addressOf(router)).toBe("/f");
  });

  test("is as tall as the window lets it, and what starts there gives the focus back", async () => {
    await openVaultOf(["想法.md"], "/n/想法.md");
    await openMore();
    expect(boxOf(sheet()).top).toBeGreaterThanOrEqual(48);
    expect(canBeTapped(item("改名").element())).toBe(true);
    await userEvent.click(item("搬移到…"));
    await expect.element(page.getByRole("dialog", { name: /搬移/ })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(more()).toHaveFocus();
  });

  test("has a folder's menu on its page", async () => {
    await openVaultOf(["專案/搬家.md"], "/f/專案");
    await openMore();
    expect(items().slice(0, 5)).toEqual(["新增筆記", "新增目錄", "改名", "搬移到…", "刪除"]);
    await expect.element(sheet().getByText("專案", { exact: true })).toBeVisible();
  });

  test("has a canvas's menu over it, and 找卡片 is beside", async () => {
    await openVaultOf(["白板.canvas"], "/n/白板.canvas");
    await openMore();
    expect(items().slice(0, 3)).toEqual(["改名", "搬移到…", "刪除"]);
    expect(items()).not.toContain("找卡片");
  });

  test("lists 標出重複的字詞 only once a note is there to mark", async () => {
    await openVaultOf(["想法.md"]);
    await openMore();
    expect(items()).not.toContain("標出重複的字詞");
    expect(items()).toContain("任務");
  });
});

test("the command palette of a phone has 瀏覽目錄 too", async () => {
  const { router } = await openVaultOf(["想法.md"], "/n/想法.md");
  await runInPalette("瀏覽目錄");
  await expect.poll(() => addressOf(router)).toBe("/f");
  expect(document.querySelector(".folder-page") ?? panic("no folder page")).not.toBeNull();
});
