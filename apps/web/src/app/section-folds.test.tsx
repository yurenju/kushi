// Folding headings and list items (收合) in the app: with a finger, and in
// what texts. What folds, the caret and the keys are for
// editor.section-folds.test.ts.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { middleOf, openCanvas, vaultWith } from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import {
  emulateTouchScreen,
  renderApp,
  showOnPhone,
  touchDrag,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const NOTE = `開頭\n\n## 交通\n${"買票\n".repeat(3)}\n### 租車\n比價\n\n## 住宿\n湖邊\n`;

const lines = () => Array.from(document.querySelectorAll<HTMLElement>(".kushi-line"));
const line = (text: string) =>
  lines().find((each) => each.textContent?.includes(text)) ?? panic(`no line ${text}`);
const toggle = (text: string) =>
  line(text).querySelector<HTMLElement>(":scope > button") ?? panic(`${text} does not fold`);
const expanded = (text: string) => toggle(text).ariaExpanded;
const editor = () => document.querySelector(".kushi-editor-text");
const middle = (element: Element) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { x: (left + right) / 2, y: (top + bottom) / 2 };
};

const openNote = async (text = NOTE) => {
  const vault = createMemoryVault({ name: "筆記庫", files: { "甲.md": text } });
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  await renderApp("/n/甲.md", source, { clock: createManualClock() });
  await expect.poll(() => lines().length).toBeGreaterThan(0);
  return vault;
};

describe.runIf(inChromium).each([
  ["a phone", () => showOnPhone()],
  ["a tablet", async () => {}],
])("with a finger on %s", (_, show) => {
  const openByTouch = async () => {
    await show();
    await emulateTouchScreen();
    await openNote();
  };

  test("a tap on the arrow right of a heading folds it, without caret or focus", async () => {
    await openByTouch();
    const arrow = toggle("交通").getBoundingClientRect();
    const text = line("交通").getBoundingClientRect();
    expect(arrow.right).toBeGreaterThan(text.right);
    expect(arrow.right).toBeLessThanOrEqual(window.innerWidth);
    expect([arrow.width, arrow.height]).toEqual([44, 44]);
    await touchTap(middle(toggle("交通")));
    await expect.poll(() => expanded("交通")).toBe("false");
    expect(document.activeElement).not.toBe(editor());
    await touchTap(middle(line("交通").querySelector(".kushi-fold-more") ?? panic("no ⋯")));
    await expect.poll(() => expanded("交通")).toBe("true");
    expect(document.activeElement).not.toBe(editor());
  });

  test("a tap on the arrow of an item folds it, and one on its box only ticks it", async () => {
    await show();
    await emulateTouchScreen();
    const vault = await openNote("- [ ] 行李\n  - 衣服\n- 票\n");
    const middleOfArrow = middle(toggle("行李"));
    await touchTap(middleOfArrow);
    await expect.poll(() => expanded("行李")).toBe("false");
    expect(document.activeElement).not.toBe(editor());
    const { left, top } = line("行李").getBoundingClientRect();
    await touchTap({ x: left + 2, y: top + 3 });
    await expect.poll(() => line("行李").dataset["taskState"]).toBe("done");
    expect(expanded("行李")).toBe("false");
    expect(vault.textOf("甲.md")).toContain("衣服");
  });

  test("a tap on the heading's text places the caret, folding nothing", async () => {
    await openByTouch();
    const { left, bottom } = line("交通").getBoundingClientRect();
    await touchTap({ x: left + 20, y: bottom - 14 });
    await expect.poll(() => document.activeElement).toBe(editor());
    expect(expanded("交通")).toBe("true");
  });

  test("a drag from the arrow and a long press on it fold nothing", async () => {
    await openByTouch();
    const from = middle(toggle("交通"));
    await touchDrag(from, { x: from.x, y: from.y + 60 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    await touchTap(middle(toggle("交通")), 600);
    expect(expanded("交通")).toBe("true");
  });
});

test("a task's description folds too", async () => {
  const task = storedTask("訂旅館", { day: "2026-12-23", description: "## 車站\n近的\n## 湖邊" });
  await openAppOn(vaultOf({ ".kushi/tasks.json": tasksFileText([task]) }));
  await userEvent.click(page.getByRole("button", { name: /^訂旅館，/ }));
  await expect.element(page.getByRole("textbox", { name: "說明" })).toBeVisible();
  await userEvent.click(toggle("車站"));
  expect(expanded("車站")).toBe("false");
  expect(line("近的").closest("[hidden]")).not.toBeNull();
});

test.runIf(inChromium)("with a finger, its arrows are inside the frame of its row", async () => {
  const task = storedTask("訂旅館", { day: "2026-12-23", description: "## 車站\n近的" });
  await emulateTouchScreen();
  await openAppOn(vaultOf({ ".kushi/tasks.json": tasksFileText([task]) }));
  await touchTap(middle(page.getByRole("button", { name: /^訂旅館，/ }).element()));
  await expect.poll(() => lines().length).toBeGreaterThan(0);
  const frame = document.querySelector(".task-row[data-expanded]") ?? panic("no open row");
  expect(toggle("車站").getBoundingClientRect().right).toBeLessThanOrEqual(
    frame.getBoundingClientRect().right,
  );
});

test("a text card of a canvas does not, read or written in", async () => {
  const text = "# 甲\n內容\n- 乙\n  - 丙";
  const node = { id: "甲", type: "text", text, x: 0, y: 0, width: 260, height: 200 };
  await openCanvas(vaultWith(JSON.stringify({ nodes: [node], edges: [] })), {
    place: { x: -200, y: -150, zoom: 1 },
  });
  expect(document.querySelectorAll(".kushi-line").length).toBeGreaterThan(0);
  expect(document.querySelectorAll(".kushi-fold-toggle")).toHaveLength(0);
  const { x, y } = middleOf("甲");
  await mouse.doubleClick(x, y);
  await expect.poll(() => paneOnScreen()?.editor()).toBeDefined();
  expect(document.querySelectorAll(".kushi-fold-toggle")).toHaveLength(0);
});
