// 今天's shortcut, ⌘⇧D or Ctrl+Shift+D (docs/keyboard-shortcuts.md).
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium } from "../editor/view/testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import {
  addressOf,
  openCommandPalette,
  renderApp,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { DAY, NOTE, diary, editorText, entry, ready, typeOn } from "./today-testing.ts";
import { compose, editor, frame } from "./typing-testing.ts";

afterEach(unmountApps);

const pressShortcut = () => userEvent.keyboard("{ControlOrMeta>}{Shift>}d{/Shift}{/ControlOrMeta}");

/** Opens a note with the caret in it. */
const inNote = async () => {
  const app = await openAppOn(diary(), "/n/日記/2026-12-22.md");
  await expect.poll(editorText).toBe("昨天的");
  editor().focus();
  return app;
};

describe("opens today", () => {
  test.each(["/", "/tasks", "/settings"])("from %s", async (place) => {
    const { router } = await openAppOn(diary(), place);
    await expect.element(entry()).toBeVisible();
    await pressShortcut();
    await ready();
    expect(addressOf(router)).toBe(DAY);
  });

  test("from the text of a note, saving what was typed", async () => {
    const { router, vault } = await inNote();
    await typeOn("X");
    await pressShortcut();
    await ready();
    expect(addressOf(router)).toBe(DAY);
    await expect.poll(() => vault.textOf("日記/2026-12-22.md")).toBe("X昨天的\n");
  });

  test("from the phone layout, with a keyboard", async () => {
    await showOnPhone();
    const { router } = await openAppOn(diary(), "/");
    await expect.element(page.getByRole("link", { name: "今天", exact: true })).toBeVisible();
    await pressShortcut();
    await expect.poll(() => addressOf(router)).toBe(DAY);
  });

  test("from the quick switcher and the command palette, closing them", async () => {
    const { router } = await openAppOn(diary(), "/tasks");
    await openCommandPalette();
    await pressShortcut();
    await ready();
    expect(addressOf(router)).toBe(DAY);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test("from 取消 beside the phone layout's search", async () => {
    await showOnPhone();
    const { router } = await openAppOn(diary(), "/");
    await userEvent.click(page.getByRole("button", { name: "搜尋" }));
    page.getByRole("button", { name: "取消" }).element().focus();
    await pressShortcut();
    await expect.poll(() => addressOf(router)).toBe(DAY);
  });

  test("from a note's name half typed, renaming it", async () => {
    const { router, vault } = await openAppOn(diary({ "想法.md": "# 想法\n" }), "/n/想法.md");
    await userEvent.click(page.getByRole("textbox", { name: "筆記名稱" }));
    await userEvent.keyboard("{End}二");
    await pressShortcut();
    await ready();
    expect(addressOf(router)).toBe(DAY);
    await expect.poll(() => vault.textOf("想法二.md")).toBe("# 想法\n");
  });

  test("from an open menu, closing it", async () => {
    const { router } = await openAppOn(diary(), "/tasks");
    await userEvent.click(page.getByRole("button", { name: "筆記庫", exact: true }));
    await expect.element(page.getByRole("menu")).toBeVisible();
    await pressShortcut();
    await ready();
    expect(addressOf(router)).toBe(DAY);
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  });
});

test("pressed in today's note, the caret stays where it was", async () => {
  const { router } = await openAppOn(diary({ [NOTE]: "早安\n" }), `/n/${NOTE}`);
  await expect.poll(editorText).toBe("早安");
  editor().focus();
  await userEvent.keyboard("{ArrowRight}");
  await pressShortcut();
  await frame();
  await typeOn("X");
  await expect.poll(editorText).toBe("早X安");
  expect(addressOf(router)).toBe(`/n/${NOTE}`);
});

test("the sidebar's 今天 shows it at the end of the row", async () => {
  await openAppOn(diary(), "/");
  await expect.element(entry()).toBeVisible();
  expect(["今天⌘⇧D", "今天Ctrl+Shift+D"]).toContain(entry().element().textContent);
});

test("over a dialog it does nothing, and what is typed there stays", async () => {
  const { router } = await openAppOn(diary(), "/tasks");
  await expect.element(entry()).toBeVisible();
  await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
  const box = page.getByRole("dialog").getByRole("textbox", { name: "新增任務" });
  await expect.element(box).toHaveFocus();
  await typeOn("訂旅館");
  // Kept from the browser all the same, which would bookmark every tab.
  const pressed: boolean[] = [];
  const listen = (event: KeyboardEvent) => {
    if (event.code === "KeyD") pressed.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", listen);
  await pressShortcut();
  window.removeEventListener("keydown", listen);
  await frame();
  expect(pressed).toEqual([true]);
  await expect.element(box).toHaveValue("訂旅館");
  expect(addressOf(router)).toBe("/tasks");
});

// A composition over CDP (docs/agents/editor-input.md): only Chromium.
test.runIf(inChromium)("it does nothing while composing", async () => {
  const { router } = await inNote();
  await compose("ㄗㄠ");
  await cdp().send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "D",
    code: "KeyD",
    modifiers: 2 + 8,
    windowsVirtualKeyCode: 229,
    nativeVirtualKeyCode: 229,
  });
  await frame();
  expect(decodeURI(addressOf(router))).toBe("/n/日記/2026-12-22.md");
  await cdp().send("Input.insertText", { text: "早" });
  await expect.poll(editorText).toBe("早昨天的");
});

test("with no vault open, it says one is needed", async () => {
  await renderApp("/", fakeVaultSource({}));
  await expect.element(page.getByRole("status", { name: "通知" })).toBeInTheDocument();
  await pressShortcut();
  await expect.poll(() => textsOf(".notice-text")).toEqual(["打開筆記庫之後才能打開今天的筆記。"]);
});
