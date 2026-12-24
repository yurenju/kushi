// A callout (Callout in docs/design-system.md) in the app: folding it with a
// finger, and its state when the note changes outside Kushi.
import { afterEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium } from "../editor/view/testing.ts";
import {
  addressOf,
  emulateTouchScreen,
  renderApp,
  showOnPhone,
  touchDrag,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const NOTE =
  "開頭\n\n> [!info]- 第一個\n> 收起的內容\n\n> [!tip]+ 第二個 [[乙]]\n> 展開的內容\n\n> [!note] 不能收合\n> 內容\n";

const openNote = async (text = NOTE) => {
  const vault = createMemoryVault({
    name: "筆記庫",
    files: { "甲.md": text, "乙.md": "乙的內容" },
  });
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const { router } = await renderApp("/n/甲.md", source, { clock: createManualClock() });
  await expect.poll(() => titles().length).toBeGreaterThan(0);
  return { vault, router };
};

const titles = () =>
  Array.from(document.querySelectorAll<HTMLElement>('.kushi-line[data-kind="callout-title"]'));
const title = (shown: string) =>
  titles().find((each) => each.textContent?.includes(shown)) ?? panic(`no callout ${shown}`);
const expanded = (shown: string) =>
  title(shown).parentElement?.querySelector(":scope > button")?.ariaExpanded;
const editor = () => document.querySelector(".kushi-editor-text");
const middle = (element: Element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};

describe.runIf(inChromium).each([
  ["a phone", () => showOnPhone()],
  ["a tablet", async () => {}],
])("with a finger on %s", (_, show) => {
  const openByTouch = async () => {
    await show();
    await emulateTouchScreen();
    return openNote();
  };

  test("a tap anywhere on the title row toggles it, without caret or focus", async () => {
    await openByTouch();
    await touchTap(middle(title("第一個")));
    await expect.poll(() => expanded("第一個")).toBe("true");
    const box = title("第一個").getBoundingClientRect();
    await touchTap({ x: box.left + 12, y: box.top + 2 });
    await expect.poll(() => expanded("第一個")).toBe("false");
    expect(document.activeElement).not.toBe(editor());
    expect(title("第一個").hasAttribute("data-callout-source")).toBe(false);
  });

  test("a tap folds it from inside its content, and the next unfolds it", async () => {
    await openByTouch();
    await touchTap(
      middle(
        title("第二個").parentElement?.querySelector('[data-kind="quote"]') ?? panic("no content"),
      ),
    );
    await expect.poll(() => document.activeElement).toBe(editor());
    const start = () => {
      const { left, top } = title("第二個").getBoundingClientRect();
      return { x: left + 40, y: top + 20 };
    };
    await touchTap(start());
    await expect.poll(() => expanded("第二個")).toBe("false");
    await touchTap(start());
    await expect.poll(() => expanded("第二個")).toBe("true");
  });

  test("the title row of one that folds is as tall as a finger needs", async () => {
    await openByTouch();
    const box = title("第一個").getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(title("不能收合").getBoundingClientRect().height).toBeLessThan(44);
  });

  test("a link in the title opens its note; a drag from the title folds nothing", async () => {
    const { router } = await openByTouch();
    const from = middle(title("第一個"));
    await touchDrag(from, { x: from.x, y: from.y + 60 });
    expect(expanded("第一個")).toBe("false");
    await new Promise((resolve) => setTimeout(resolve, 300));
    await touchTap(middle(title("第二個").querySelector(".kushi-link") ?? panic("no link")));
    await expect.poll(() => addressOf(router)).toBe("/n/乙.md");
  });

  test("a tap on a title that cannot fold places the caret", async () => {
    await openByTouch();
    await touchTap(middle(title("不能收合")));
    await expect.poll(() => document.activeElement).toBe(editor());
  });
});

test("a note changed outside keeps what is folded and what is not", async () => {
  const { vault } = await openNote();
  const toggle = title("第一個").parentElement?.querySelector("button") ?? panic("no toggle");
  await userEvent.click(toggle);
  expect(expanded("第一個")).toBe("true");
  vault.writeOutside(
    "甲.md",
    `${NOTE.replace("開頭", "改過的開頭\n多一行")}\n> [!info]- 新的\n> 內容\n`,
  );
  window.dispatchEvent(new FocusEvent("focus"));
  await expect.poll(() => titles().length).toBe(4);
  expect(["第一個", "第二個", "新的"].map(expanded)).toEqual(["true", "true", "true"]);
});

test("a caret below a folded callout stays on its line when lines come in above, and nothing unfolds", async () => {
  const { vault } = await openNote("開頭\n\n> [!info]- 第一個\n> 收起的內容\n最後一行");
  const lines = () => Array.from(document.querySelectorAll<HTMLElement>(".kushi-line"));
  await userEvent.click(lines().at(-1) ?? panic("no line"));
  await expect.poll(() => lines().at(-1)?.hasAttribute("data-caret-line")).toBe(true);
  vault.writeOutside("甲.md", "開頭\n多一行\n\n> [!info]- 第一個\n> 收起的內容\n最後一行");
  window.dispatchEvent(new FocusEvent("focus"));
  await expect.poll(() => lines().length).toBe(6);
  expect(expanded("第一個")).toBe("false");
  expect(lines().at(-1)?.hasAttribute("data-caret-line")).toBe(true);
});

test("a note opened again starts from its - and +", async () => {
  await openNote();
  const toggle = title("第一個").parentElement?.querySelector("button") ?? panic("no toggle");
  await userEvent.click(toggle);
  unmountApps();
  await openNote();
  expect([expanded("第一個"), expanded("第二個")]).toEqual(["false", "true"]);
});
