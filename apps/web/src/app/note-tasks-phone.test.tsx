// A checkbox in a note made a task, and back, in the phone layout (#504).
import { act } from "react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import {
  beginWriting,
  canBeTapped,
  emulateTouchScreen,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  textsOf,
  touchTap,
  unmountApps,
} from "./testing.tsx";

beforeEach(() => showOnPhone());
afterEach(unmountApps);

const NOTE = "旅行.md";
const TEXT = "- [ ] 買票 ^t-a1\n- [ ] 訂房\n- [x] 換錢 ^t-a2\n正文";
const tasks = () => [
  { ...storedTask("買票", { day: "2026-12-24" }), id: "t-a1" },
  { ...storedTask("換錢", { status: "done" }), id: "t-a2" },
];

const openNote = async (stored = tasksFileText(tasks())) => {
  const vault = vaultOf({ [NOTE]: TEXT, [taskStorePath]: stored });
  const app = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
  await expect.poll(() => document.querySelectorAll(".kushi-task-tag").length).toBe(3);
  return { ...app, save: () => act(async () => app.clock.advance(1500)) };
};
const line = (index: number): HTMLElement =>
  document.querySelectorAll<HTMLElement>(".kushi-line")[index] ?? panic(`no line ${index}`);
const tagOf = (index: number): HTMLElement =>
  line(index).querySelector<HTMLElement>(".kushi-task-tag") ?? panic(`line ${index} has no tag`);
const says = (index: number) => tagOf(index).dataset["text"];
/** Whether 「＋ 變成任務」 shows on the line. */
const offers = (index: number) => getComputedStyle(tagOf(index), "::before").visibility;
const tapText = (index: number) => userEvent.click(line(index), { position: { x: 40, y: 10 } });
const middleOf = (index: number) => {
  const { left, right, top, bottom, width } = tagOf(index).getBoundingClientRect();
  return { x: width === 0 ? right + 20 : (left + right) / 2 + 4, y: (top + bottom) / 2 };
};
const tapTag = (index: number) => {
  const { x, y } = middleOf(index);
  return mouse.click(x, y);
};
const sheet = () => document.querySelector<HTMLDialogElement>("dialog.bottom-sheet[open]");
const buttons = () => textsOf(".bottom-sheet button");
const press = (name: string) => userEvent.click(page.getByRole("dialog").getByText(name));
const editorFocused = () => document.activeElement?.classList.contains("kushi-editor-text");

describe("a checkbox on a phone", () => {
  test("offers to become a task once its text is tapped; its box only checks it", async () => {
    const { save, vault } = await openNote();
    const mark = line(1).querySelector(".kushi-task-mark") ?? panic("no box");
    const box = mark.getBoundingClientRect();
    await mouse.click(box.right - 5, (box.top + box.bottom) / 2);
    expect(line(1).dataset["taskState"]).toBe("done");
    // Not pointed at, as after a tap.
    await mouse.move(200, 600);
    expect([offers(1), sheet()]).toEqual(["hidden", null]);
    await mouse.click(box.right - 5, (box.top + box.bottom) / 2);
    await tapText(1);
    expect([offers(1), sheet()]).toEqual(["visible", null]);
    await tapTag(1);
    expect(textsOf(".bottom-sheet-title")).toEqual(["訂房"]);
    expect(buttons()).toEqual(["今天", "明天", "下週一", "選日期…", "不排日期"]);
    expect(document.querySelector(".bottom-sheet [aria-pressed=true]")).toBeNull();
    // The keyboard is away.
    expect(editorFocused()).toBe(false);
    await press("下週一");
    await expect.poll(sheet).toBeNull();
    expect([says(1), editorFocused()]).toEqual(["12/28 週一", true]);
    await save();
    const task = storedFile(vault).tasks.at(-1);
    expect(task).toMatchObject({ title: "訂房", day: "2026-12-28" });
    expect(vault.textOf(NOTE)).toContain(`- [ ] 訂房 ^${task?.id}`);
  });
});

describe("a task line on a phone", () => {
  test("is put on another day", async () => {
    const { save, vault } = await openNote();
    await tapTag(0);
    expect(buttons()).toEqual([
      "今天",
      "明天",
      "下週一",
      "選日期…",
      "不排日期",
      "移到…底下",
      "變回勾選框",
    ]);
    expect(textsOf(".bottom-sheet [aria-pressed=true]")).toEqual(["明天"]);
    await press("不排日期");
    await expect.poll(() => says(0)).toBe("沒排日期");
    // Nothing was being typed: no keyboard comes up.
    expect([sheet(), editorFocused()]).toEqual([null, false]);
    await save();
    expect(changesOf(vault, "買票")).toEqual([{ day: null }]);
  });

  test("is a checkbox again; a finished one is put on no other day", async () => {
    const { save, vault } = await openNote();
    await tapTag(2);
    expect(buttons()).toEqual(["移到…底下", "變回勾選框"]);
    await press("變回勾選框");
    await expect.poll(sheet).toBeNull();
    await save();
    expect(vault.textOf(NOTE)).toContain("- [x] 換錢\n");
    expect(changesOf(vault, "換錢")).toEqual([{ deleted: true }]);
  });

  test.each(["the system's back", "a tap outside"])("%s changes nothing", async (how) => {
    const { save, vault, router } = await openNote();
    await tapTag(0);
    expect(sheet()).not.toBeNull();
    if (how === "a tap outside") await mouse.click(100, 60);
    else router.history.back();
    await expect.poll(sheet).toBeNull();
    await save();
    expect([vault.textOf(NOTE), changesOf(vault, "買票")]).toEqual([TEXT, []]);
    expect(router.state.location.pathname).toContain("/n/");
  });

  test("tells why it cannot be changed", async () => {
    const { save, vault } = await openNote(JSON.stringify({ version: 2, tasks: tasks() }));
    await tapTag(0);
    expect(textsOf(".bottom-sheet [role=alert]").join("")).toContain("較新版本的 Kushi");
    expect(buttons()).toEqual([]);
    await save();
    expect(vault.textOf(NOTE)).toBe(TEXT);
  });

  test("has its menu in place of the sheet once the window is wide", async () => {
    await openNote();
    await tapTag(0);
    await showOnComputer();
    await expect.element(page.getByRole("menuitem", { name: "變回勾選框" })).toBeVisible();
    await expect.poll(sheet).toBeNull();
  });
});

describe("for a finger", () => {
  test.runIf(inChromium).each([320, 390])("all of it can be tapped, %i px wide", async (width) => {
    await showOnPhone(width, 640);
    await emulateTouchScreen();
    await openNote();
    // Anywhere within 44px, also over the line below.
    const { x, y } = middleOf(0);
    await touchTap({ x, y: y + 20 });
    await expect.poll(sheet).not.toBeNull();
    await press("選日期…");
    await showKeyboard(400);
    for (const button of document.querySelectorAll<HTMLElement>(".bottom-sheet button")) {
      const { width: wide, height } = button.getBoundingClientRect();
      expect([Math.min(wide, 44), Math.min(height, 44)]).toEqual([44, 44]);
      button.scrollIntoView({ block: "nearest" });
      expect(canBeTapped(button)).toBe(true);
    }
    expect(document.documentElement.scrollWidth).toBe(width);
    expect(sheet()?.scrollWidth).toBe(sheet()?.clientWidth);
  });

  test.runIf(inChromium)("「＋ 變成任務」 is as large", async () => {
    await emulateTouchScreen();
    await openNote();
    await beginWriting();
    await tapText(1);
    const { x, y } = middleOf(1);
    await touchTap({ x, y: y + 20 });
    await expect.poll(sheet).not.toBeNull();
    expect(textsOf(".bottom-sheet-title")).toEqual(["訂房"]);
  });
});
