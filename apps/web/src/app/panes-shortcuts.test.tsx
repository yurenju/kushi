// The shortcuts of the panes (窗格), ⌘⇧E and ⌘⇧X or Ctrl+Shift+E and
// Ctrl+Shift+X (docs/keyboard-shortcuts.md), and the tooltips that tell of
// shortcuts in the top bar.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { inChromium } from "../editor/view/testing.ts";
import { editorIn, forAWhile, openSideBySide, paneOf, shown, textIn } from "./panes-testing.ts";
import { unmountApps } from "./testing.tsx";
import { compose } from "./typing-testing.ts";

afterEach(unmountApps);

const ready = (name: string) => expect.poll(() => textIn(name)).toBe("原本的\n");
const press = (key: "e" | "x") =>
  userEvent.keyboard(`{ControlOrMeta>}{Shift>}${key}{/Shift}{/ControlOrMeta}`);

/** Presses, and tells whether each of the keys was kept from the browser. */
const kept = async (key: "e" | "x") => {
  const pressed: boolean[] = [];
  const listen = (event: KeyboardEvent) => {
    if (event.key.toLowerCase() === key) pressed.push(event.defaultPrevented);
  };
  window.addEventListener("keydown", listen);
  await press(key);
  window.removeEventListener("keydown", listen);
  return pressed;
};

/** 甲 beside 乙, both typed in, the caret in 乙. */
const inTheSecond = async () => {
  const opened = await openSideBySide(["甲.md", "乙.md"]);
  await ready("甲");
  await ready("乙");
  await userEvent.click(editorIn("甲"));
  await userEvent.click(editorIn("乙"));
  await expect.poll(shown).toEqual(["甲", "「乙」"]);
  return opened;
};

describe("with several panes", () => {
  test("one goes to the next, round the end, the caret with it", async () => {
    await inTheSecond();
    await press("e");
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await expect.poll(() => document.activeElement).toBe(editorIn("甲"));
    await press("e");
    await expect.poll(shown).toEqual(["甲", "「乙」"]);
    await expect.poll(() => document.activeElement).toBe(editorIn("乙"));
  });

  test("the other closes the one in use, what was typed in it written", async () => {
    const { vault } = await inTheSecond();
    await userEvent.keyboard("寫");
    await press("x");
    await expect.poll(shown).toEqual(["「甲」"]);
    await expect.poll(() => document.activeElement).toBe(editorIn("甲"));
    await expect.poll(() => vault.textOf("乙.md")).toContain("寫");
  });

  test("a note's name half typed is its name as the pane closes, and the focus is in the other", async () => {
    const { vault } = await inTheSecond();
    await userEvent.click(paneOf("乙").querySelector('[aria-label="筆記名稱"]') ?? document.body);
    await userEvent.keyboard("{End}二");
    await press("x");
    await expect.poll(shown).toEqual(["「甲」"]);
    await expect.poll(() => vault.textOf("乙二.md")).toBe("原本的\n");
    await expect.poll(() => document.activeElement).toBe(editorIn("甲"));
  });

  test("held down, it closes one alone", async () => {
    await openSideBySide(["甲.md", "乙.md", "丙.md"]);
    await ready("丙");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}{x>5/}{/Shift}{/ControlOrMeta}");
    await forAWhile();
    expect(shown()).toHaveLength(2);
  });

  test("over a dialog they do nothing, and are kept from the browser", async () => {
    await inTheSecond();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    expect(await kept("e")).toEqual([true]);
    expect(await kept("x")).toEqual([true]);
    await forAWhile();
    expect(shown()).toEqual(["甲", "「乙」"]);
  });

  test("from an open menu, they close it", async () => {
    await inTheSecond();
    await userEvent.click(
      paneOf("乙").querySelector('[aria-label="這篇筆記的選單"]') ?? document.body,
    );
    await expect.element(page.getByRole("menu")).toBeVisible();
    await press("e");
    await expect.poll(shown).toEqual(["「甲」", "乙"]);
    await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  });

  // A composition over CDP (docs/agents/editor-input.md): only Chromium.
  test.runIf(inChromium)("they do nothing while composing", async () => {
    await inTheSecond();
    await compose("ㄗㄠ");
    for (const key of ["E", "X"]) {
      await cdp().send("Input.dispatchKeyEvent", {
        type: "rawKeyDown",
        key,
        code: `Key${key}`,
        modifiers: 2 + 8,
        windowsVirtualKeyCode: 229,
        nativeVirtualKeyCode: 229,
      });
    }
    await forAWhile();
    expect(shown()).toEqual(["甲", "「乙」"]);
  });
});

test("with one pane the keys are left to the browser", async () => {
  await openSideBySide(["甲.md"]);
  await ready("甲");
  expect(await kept("e")).toEqual([false]);
  expect(await kept("x")).toEqual([false]);
  expect(shown()).toEqual(["「甲」"]);
});

test("the buttons with only an icon in the top bar say in a tooltip what they do, and their keys", async () => {
  await inTheSecond();
  const tooltipOf = (label: string) =>
    document.querySelector(`button[aria-label="${label}"]`)?.getAttribute("title");
  expect(["關閉這一格（⌘⇧X）", "關閉這一格（Ctrl+Shift+X）"]).toContain(tooltipOf("關閉這一格"));
  expect(["開合側欄（⌘⇧\\）", "開合側欄（Ctrl+Shift+\\）"]).toContain(tooltipOf("側欄"));
  expect(tooltipOf("這篇筆記的選單")).toBe("這篇筆記的選單");
});
