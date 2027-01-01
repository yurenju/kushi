// How far around a checkbox's box in a note a finger reaches it (#629).
import { afterEach, describe, expect, test } from "vitest";
import { cdp } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { openAppOn, vaultOf } from "./tasks/testing.ts";
import {
  beginWriting,
  emulateTouchScreen,
  showOnPhone,
  touchDrag,
  touchTap,
  unmountApps,
} from "./testing.tsx";

afterEach(unmountApps);

const LONG = "整理要帶的東西，衣服和充電器都先放在同一個地方，".repeat(6);
const TEXT = [
  "正文",
  "- [ ] 買票",
  "- [x] 訂房",
  "- [-] 換錢",
  "  - [ ] 問匯率",
  `- [ ] ${LONG}`,
  "- 圓點",
  "",
  "> - [ ] 引用裡的",
].join("\n");
const [FIRST, DONE, CANCELLED, NESTED, WRAPPED, QUOTED] = [1, 2, 3, 4, 5, 8] as const;

const openNote = async () => {
  await openAppOn(vaultOf({ "旅行.md": TEXT }), `/n/${encodeURIComponent("旅行.md")}`);
  await expect.poll(() => document.querySelectorAll(".kushi-task-mark").length).toBe(6);
};
const line = (index: number): HTMLElement =>
  document.querySelectorAll<HTMLElement>(".kushi-line")[index] ?? panic(`no line ${index}`);
const editor = () => document.querySelector<HTMLElement>(".kushi-editor-text");
const editorFocused = () => document.activeElement === editor();
/** The state of every checkbox, from the top. */
const states = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('.kushi-line[data-kind="task"]'),
    (element) => element.dataset["taskState"] ?? "open",
  );
const AT_FIRST = ["open", "done", "cancelled", "open", "open", "open"];
/** The states with those of the checkboxes at `changed` as given. */
const statesWith = (changed: Readonly<Record<number, string>>) =>
  AT_FIRST.map((state, index) => changed[index] ?? state);

/** Where the text of the line starts, and the row the box is on. */
const placeOf = (index: number) => {
  const element = line(index);
  const { left, top, bottom } = element.getBoundingClientRect();
  const { paddingLeft, lineHeight } = getComputedStyle(element);
  return { text: left + parseFloat(paddingLeft), top, bottom, row: parseFloat(lineHeight) };
};

describe.runIf(inChromium).each([
  ["a phone", () => showOnPhone(411, 800)],
  ["a tablet", async () => {}],
])("with a finger on %s", (_, show) => {
  const openByTouch = async () => {
    await show();
    await emulateTouchScreen();
    await openNote();
  };

  test("a tap within 44px left of the text, all the item's height, only checks it", async () => {
    await openByTouch();
    const first = placeOf(FIRST);
    await touchTap({ x: first.text - 42, y: first.top + 2 });
    await expect.poll(states).toEqual(statesWith({ 0: "done" }));
    await touchTap({ x: first.text - 2, y: first.bottom - 2 });
    await expect.poll(states).toEqual(AT_FIRST);
    const done = placeOf(DONE);
    await touchTap({ x: done.text - 3, y: done.top + 2 });
    await expect.poll(states).toEqual(statesWith({ 1: "open" }));
    const cancelled = placeOf(CANCELLED);
    await touchTap({ x: cancelled.text - 40, y: cancelled.bottom - 2 });
    await expect.poll(states).toEqual(statesWith({ 1: "open", 2: "open" }));
    expect(editorFocused()).toBe(false);
  });

  test("a slower tap, which the browser makes a press of, leaves the focus too", async () => {
    await openByTouch();
    const { text, top } = placeOf(FIRST);
    await touchTap({ x: text - 30, y: top + 10 }, 450);
    await expect.poll(states).toEqual(statesWith({ 0: "done" }));
    expect(editorFocused()).toBe(false);
  });

  test("a mouse there still selects by rows in an item of several", async () => {
    await openByTouch();
    await beginWriting();
    const { text, bottom } = placeOf(WRAPPED);
    await mouse.drag({ x: text + 60, y: bottom - 10 }, { x: text - 12, y: bottom - 10 });
    const selected = document.getSelection()?.toString().length ?? 0;
    expect(selected).toBeGreaterThan(0);
    expect(selected).toBeLessThan(10);
  });

  test("nested, in a quote and over several rows, too", async () => {
    await openByTouch();
    const nested = placeOf(NESTED);
    await touchTap({ x: nested.text - 40, y: nested.top + 3 });
    await expect.poll(states).toEqual(statesWith({ 3: "done" }));
    const wrapped = placeOf(WRAPPED);
    expect(wrapped.bottom - wrapped.top).toBeGreaterThan(wrapped.row * 1.5);
    await touchTap({ x: wrapped.text - 20, y: wrapped.bottom - 3 });
    await expect.poll(states).toEqual(statesWith({ 3: "done", 4: "done" }));
    const quoted = placeOf(QUOTED);
    await touchTap({ x: quoted.text - 40, y: quoted.top + 3 });
    await expect.poll(states).toEqual(statesWith({ 3: "done", 4: "done", 5: "done" }));
    expect(editorFocused()).toBe(false);
  });

  test("the text still takes the caret; at its start, the source shown is text to tap", async () => {
    await openByTouch();
    await beginWriting();
    const { text, top, row } = placeOf(FIRST);
    await touchTap({ x: text + 3, y: top + row / 2 });
    await expect.poll(editorFocused).toBe(true);
    await expect.poll(() => line(FIRST).hasAttribute("data-show-source")).toBe(true);
    // Apart, so that it is no double tap.
    await new Promise((resolve) => setTimeout(resolve, 400));
    await touchTap({ x: text - 15, y: top + row / 2 });
    await expect.poll(() => document.getSelection()?.focusOffset).toBeGreaterThan(0);
    expect(states()).toEqual(AT_FIRST);
    // The other boxes stay as large, and leave the caret where it is.
    const nested = placeOf(NESTED);
    await touchTap({ x: nested.text - 40, y: nested.top + 3 });
    await expect.poll(states).toEqual(statesWith({ 3: "done" }));
    expect(line(FIRST).hasAttribute("data-show-source")).toBe(true);
  });

  test("a tap while an IME composes keeps what is composed, and checks it", async () => {
    await openByTouch();
    await beginWriting();
    const { left, top } = line(0).getBoundingClientRect();
    await touchTap({ x: left + 200, y: top + 10 });
    await expect.poll(editorFocused).toBe(true);
    await cdp().send("Input.imeSetComposition", { text: "ㄅ", selectionStart: 1, selectionEnd: 1 });
    await expect.poll(() => line(0).textContent).toBe("正文ㄅ");
    const first = placeOf(FIRST);
    await touchTap({ x: first.text - 40, y: first.top + 3 });
    await expect.poll(states).toEqual(statesWith({ 0: "done" }));
    expect(line(0).textContent).toBe("正文ㄅ");
    expect(editorFocused()).toBe(true);
  });

  test("a finger that moves on from there checks nothing", async () => {
    await openByTouch();
    const { text, top } = placeOf(WRAPPED);
    await touchDrag({ x: text - 20, y: top + 10 }, { x: text - 20, y: top - 60 });
    expect(states()).toEqual(AT_FIRST);
  });

  test("the text and the boxes are where they are for a mouse", async () => {
    await show();
    await openNote();
    // Within the text: the bar above it is taller for a finger.
    const places = () => {
      const text = (editor() ?? panic("no editor")).getBoundingClientRect();
      return Array.from(document.querySelectorAll(".kushi-line, .kushi-task-mark"), (element) => {
        const { left, top, width, height } = element.getBoundingClientRect();
        return [left - text.left, top - text.top, width, height];
      });
    };
    const before = places();
    await emulateTouchScreen();
    await expect.poll(() => document.documentElement.hasAttribute("data-touch")).toBe(true);
    expect(places()).toEqual(before);
  });
});

test("with a mouse only the box itself checks it", async () => {
  await openNote();
  const { text, top, row } = placeOf(FIRST);
  // Between the box and the text, and left of the box.
  await mouse.click(text - 3, top + row / 2);
  await mouse.click(text - 30, top + row / 2);
  expect(states()).toEqual(AT_FIRST);
  const nested = placeOf(NESTED);
  await mouse.click(nested.text - 12, nested.top + nested.row / 2);
  await expect.poll(states).toEqual(statesWith({ 3: "done" }));
});
