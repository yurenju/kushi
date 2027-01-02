// A checkbox in a note made a task, and back (#501), and what follows what while the note is open (#502).
import { act } from "react";
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { taskStorePath } from "@kushi/core/core/tasks/index.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  changesOf,
  clickLineBox,
  openAppOn,
  storedFile,
  storedTask,
  taskGroups,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { openCommandPalette, paletteRows, runInPalette, textsOf, unmountApps } from "./testing.tsx";

afterEach(unmountApps);

const NOTE = "旅行.md";

/** Opens the note with `text`, over a vault with `tasks`. */
const openNote = async (
  text: string,
  tasks: Parameters<typeof tasksFileText>[0] = [],
  more: Record<string, string> = {},
) => {
  const vault = vaultOf({ [NOTE]: text, [taskStorePath]: tasksFileText(tasks), ...more });
  const app = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
  await expect.poll(tags).not.toEqual([]);
  return app;
};

const line = (index: number): HTMLElement =>
  document.querySelectorAll<HTMLElement>(".kushi-line")[index] ?? panic(`no line ${index}`);
const tagOf = (index: number): HTMLElement =>
  line(index).querySelector<HTMLElement>(".kushi-task-tag") ?? panic(`line ${index} has no tag`);
/** What each line's tag says; empty for a checkbox, undefined where there is none. */
const tags = () =>
  Array.from(document.querySelectorAll(".kushi-line"), (element) => {
    const tag = element.querySelector<HTMLElement>(".kushi-task-tag");
    return tag === null ? undefined : (tag.dataset["text"] ?? "");
  });
const menuItems = () => textsOf(".line-task-menu [role=menuitem]").map((text) => text?.trim());
const item = (name: string | RegExp) => page.getByRole("menuitem", { name });
/** Puts the caret at the end of the line. */
const caretOn = async (index: number) => {
  // Not by its text, which the note list may show as well.
  const { left, top } = line(index).getBoundingClientRect();
  await mouse.click(left + 30, top + 10);
  await userEvent.keyboard("{End}");
};
const saved = (clock: { advance: (ms: number) => void }) => act(async () => clock.advance(1500));
/** Clicks what follows the text of the line: its day, or 「＋ 變成任務」, which is drawn outside its element. */
const clickTag = async (index: number) => {
  const { left, right, top, bottom, width } = tagOf(index).getBoundingClientRect();
  await mouse.click(width === 0 ? right + 20 : (left + right) / 2 + 4, (top + bottom) / 2);
};
const noteText = (vault: MemoryVault) => vault.textOf(NOTE);
const editorFocused = () => document.activeElement?.classList.contains("kushi-editor-text");

describe("a checkbox made a task", () => {
  test("on a day: in the note's file by its ID, on the task page under the day", async () => {
    const { vault, clock, router } = await openNote("- [ ] 買 **票**\n- [ ] 訂房");
    await caretOn(0);
    await clickTag(0);
    expect(menuItems()).toEqual([
      "今天 12/23",
      "明天 12/24",
      "下週一 12/28",
      "選日期…",
      "不排日期",
    ]);
    await item(/明天/).click();
    expect(tags()).toEqual(["明天", ""]);
    expect(document.querySelector(".line-task-menu")).toBeNull();
    expect(editorFocused()).toBe(true);
    await saved(clock);
    const [task] = storedFile(vault).tasks;
    expect(task).toMatchObject({ title: "買 **票**", status: "open", day: "2026-12-24" });
    expect(noteText(vault)).toBe(`- [ ] 買 **票** ^${task?.id}\n- [ ] 訂房`);
    await act(() => router.navigate({ to: "/tasks" }));
    expect(taskGroups()).toEqual([["之後", "1", [["買 **票**", "明天"]]]]);
  });

  test("on no day, and a finished one keeps its state", async () => {
    const { vault, clock } = await openNote("- [x] 買票\n- [-] 訂房\n- [ ] ");
    for (const index of [0, 1]) {
      await userEvent.click(line(index), { position: { x: 40, y: 10 } });
      await clickTag(index);
      await item("不排日期").click();
    }
    expect(tags()).toEqual(["沒排日期", "沒排日期", undefined]);
    await saved(clock);
    expect(storedFile(vault).tasks.map(({ status, day }) => [status, day])).toEqual([
      ["done", null],
      ["cancelled", null],
    ]);
  });

  test("today, in today's daily note: in the list above and in the text", async () => {
    const vault = vaultOf({
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
      "日記/2026-12-23.md": "- [ ] 買票",
    });
    await openAppOn(vault, `/n/${encodeURIComponent("日記")}/2026-12-23.md`);
    await expect.poll(tags).toEqual([""]);
    await caretOn(0);
    await clickTag(0);
    await item(/今天/).click();
    expect(tags()).toEqual(["今天"]);
    expect(textsOf(".daily-tasks .task-title")).toEqual(["買票"]);
  });
});

describe("a task line", () => {
  const task = () => ({ ...storedTask("買票", { day: "2026-12-24" }), id: "t-a1" });
  const LINE = "- [ ] 買票 ^t-a1";

  test("changes its task's day, and the note's file stays as it is", async () => {
    const { vault, clock } = await openNote(LINE, [task()]);
    await expect.poll(tags).toEqual(["明天"]);
    await clickTag(0);
    expect(menuItems().slice(-3)).toEqual(["不排日期", "移到…底下", "變回勾選框"]);
    await item(/今天/).click();
    expect(tags()).toEqual(["今天"]);
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([{ day: "2026-12-23" }]);
    expect(noteText(vault)).toBe(LINE);
  });

  test("turned back into a checkbox: the task is deleted, the text stays; undo brings the same one back", async () => {
    const { vault, clock } = await openNote("- [ ] 買票 ^t-a1\n正文", [task()]);
    await expect.poll(tags).toEqual(["明天", undefined]);
    await caretOn(1);
    await clickTag(0);
    await item("變回勾選框").click();
    expect(tags()).toEqual(["", undefined]);
    await saved(clock);
    expect(noteText(vault)).toBe("- [ ] 買票\n正文");
    expect(changesOf(vault, "買票")).toEqual([{ deleted: true }]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(tags()).toEqual(["明天", undefined]);
    await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(tags()).toEqual(["", undefined]);
    await userEvent.keyboard("{Control>}z{/Control}");
    await saved(clock);
    expect(noteText(vault)).toBe("- [ ] 買票 ^t-a1\n正文");
    expect(storedFile(vault).tasks).toHaveLength(1);
    expect(storedFile(vault).tasks[0]).not.toMatchObject({ deleted: true });
  });

  test("deleted elsewhere, and made a task again: undo takes that back", async () => {
    const { vault, clock } = await openNote("- [ ] 買票 ^t-a1\n正文", [
      { ...storedTask("買票", { deleted: true }), id: "t-a1" },
    ]);
    await caretOn(1);
    await caretOn(0);
    await clickTag(0);
    await item(/明天/).click();
    expect(tags()).toEqual(["明天", undefined]);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(tags()).toEqual(["", undefined]);
    await saved(clock);
    expect(storedFile(vault).tasks).toMatchObject([{ id: "t-a1", deleted: true }]);
    expect(noteText(vault)).toBe("- [ ] 買票 ^t-a1\n正文");
  });

  test("finished, is put on no other day", async () => {
    await openNote("- [x] 買票 ^t-a1", [
      { ...storedTask("買票", { status: "done", day: "2026-12-21" }), id: "t-a1" },
    ]);
    await expect.poll(tags).toEqual(["12/21"]);
    await clickTag(0);
    expect(menuItems()).toEqual(["移到…底下", "變回勾選框"]);
  });

  test("of a deleted task is a checkbox, until it is back; made a task again it is the same one", async () => {
    const { vault, clock } = await openNote(LINE, [
      { ...storedTask("買票", { deleted: true }), id: "t-a1" },
    ]);
    await caretOn(0);
    await clickTag(0);
    await item("不排日期").click();
    expect(tags()).toEqual(["沒排日期"]);
    await saved(clock);
    expect(storedFile(vault).tasks).toHaveLength(1);
    expect(noteText(vault)).toBe(LINE);
  });

  test("whose task is nowhere gets a new one", async () => {
    const { vault, clock } = await openNote("- [ ] 買票 ^t-gone");
    await caretOn(0);
    await clickTag(0);
    await item("不排日期").click();
    await saved(clock);
    expect(noteText(vault)).toBe(`- [ ] 買票 ^${storedFile(vault).tasks[0]?.id}`);
  });

  test("deleted from the note leaves its task", async () => {
    const { vault, clock } = await openNote(LINE, [task()]);
    await caretOn(0);
    await userEvent.keyboard("{Shift>}{Home}{Home}{/Shift}{Backspace}");
    await saved(clock);
    expect(noteText(vault)).not.toContain("買票");
    expect(storedFile(vault).tasks[0]).toMatchObject({ title: "買票" });
    expect(changesOf(vault, "買票")).toEqual([]);
  });
});

describe("the choice from the keyboard", () => {
  test("Ctrl+Enter opens it on the first item, and Escape gives the text the focus back", async () => {
    await openNote("- [ ] 買票\n正文");
    await caretOn(0);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.element(item(/今天/)).toHaveFocus();
    await expect.element(page.getByRole("menu", { name: "把「買票」變成任務" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(menuItems).toEqual([]);
    expect(editorFocused()).toBe(true);
    await userEvent.keyboard("了{Control>}{Enter}{/Control}{ArrowDown}{Enter}");
    expect(tags()).toEqual(["明天", undefined]);
    expect(line(0).textContent).toBe("- [ ] 買票了");
    expect(editorFocused()).toBe(true);
  });

  test("a day is typed too", async () => {
    await openNote("- [ ] 買票");
    await caretOn(0);
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.element(item(/今天/)).toHaveFocus();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
    await expect.element(page.getByLabelText("日期", { exact: true })).toHaveFocus();
    // Which part of the date comes first is the browser's language's: a key, then the whole of it.
    await userEvent.keyboard("{ArrowUp}");
    await userEvent.fill(page.getByLabelText("日期", { exact: true }), "2027-01-05");
    await userEvent.keyboard("{Enter}");
    expect(tags()).toEqual(["1/5 週二"]);
    expect(editorFocused()).toBe(true);
  });

  test("the command palette has it while the caret is on a checkbox", async () => {
    await openNote("- [ ] 買票\n正文");
    await caretOn(1);
    await openCommandPalette();
    expect(paletteRows().some((row) => row?.includes("變成任務或改期…"))).toBe(false);
    await userEvent.keyboard("{Escape}");
    await caretOn(0);
    await runInPalette("變成任務或改期…");
    await expect.element(item(/今天/)).toHaveFocus();
  });
});

test("while tasks cannot be changed the choice says why, and the note is written as ever", async () => {
  const vault = vaultOf({ [NOTE]: "- [ ] 買票", [taskStorePath]: "不是 JSON" });
  const { clock } = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
  await expect.poll(tags).toEqual([""]);
  await caretOn(0);
  await clickTag(0);
  await expect.element(item(/今天/)).toHaveAttribute("aria-disabled", "true");
  await expect.element(page.getByText(/任務檔案/)).toBeVisible();
  await item(/今天/).click({ force: true });
  expect(tags()).toEqual([""]);
  await userEvent.keyboard("{Escape}了");
  await saved(clock);
  expect(noteText(vault)).toBe("- [ ] 買票了");
  expect(vault.textOf(taskStorePath)).toBe("不是 JSON");
});

test("a checkbox written where there was none can be a task, the tasks read then", async () => {
  const { vault, clock } = await openNote("正文");
  await caretOn(0);
  await userEvent.keyboard("{Enter}- [[ ] 買票{Control>}{Enter}{/Control}");
  await item("不排日期").click();
  await expect.poll(tags).toEqual([undefined, "沒排日期"]);
  await saved(clock);
  expect(noteText(vault)).toMatch(/^正文\n- \[ \] 買票 \^t-/);
});

describe("a task line and its task, while the note is open", () => {
  const DAILY = "日記/2026-12-23.md";
  const task = (values: Parameters<typeof storedTask>[1] = {}, id = "t-a1") => ({
    ...storedTask("買票", { day: "2026-12-23", ...values }),
    id,
  });
  /** Today's daily note with `text`: the tasks of the day are listed above it, on the same page. */
  const openDaily = async (text: string, tasks = [task()]) => {
    const vault = vaultOf({
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
      [DAILY]: text,
      [taskStorePath]: tasksFileText(tasks),
    });
    const app = await openAppOn(vault, `/n/${encodeURIComponent("日記")}/2026-12-23.md`);
    await expect.poll(tags).toContain("今天");
    return { ...app, text: () => vault.textOf(DAILY) };
  };
  const shown = (index: number) => line(index).textContent;
  const clickBox = (index: number) => clickLineBox(line(index));
  const listed = () => page.getByRole("checkbox", { name: "買票" });
  /** Gives the task listed above the note another title there. */
  const renameAbove = async (title: string) => {
    await userEvent.click(page.getByRole("button", { name: "買票，修改標題" }));
    await userEvent.keyboard(`{Control>}a{/Control}${title}{Enter}`);
  };

  test("checked in the text it is done in the list above, and the other way around", async () => {
    const { vault, clock, text } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await clickBox(0);
    await expect.element(listed()).toBeChecked();
    await userEvent.click(listed());
    expect(shown(0)).toBe("- [ ] 買票");
    await userEvent.click(listed());
    expect(shown(0)).toBe("- [x] 買票");
    await saved(clock);
    expect(text()).toBe("- [x] 買票 ^t-a1\n正文");
    expect(changesOf(vault, "買票")).toEqual([
      { status: "done" },
      { status: "open" },
      { status: "done" },
    ]);
  });

  test("cancelled in the text, so is the task", async () => {
    const { vault, clock } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await caretOn(0);
    await userEvent.keyboard("{Home}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Delete}-");
    await saved(clock);
    expect(shown(0)).toBe("- [-] 買票");
    expect(changesOf(vault, "買票")).toEqual([{ status: "cancelled" }]);
  });

  test("a title typed is one change of the task, once the caret leaves the line", async () => {
    const { vault, clock } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await caretOn(0);
    await userEvent.keyboard("去東京");
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([]);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => textsOf(".daily-tasks .task-title")).toEqual(["買票去東京"]);
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([{ title: "買票去東京" }]);
  });

  test("a title typed is the task's when the note closes", async () => {
    const { vault, clock, router } = await openDaily("- [ ] 買票 ^t-a1");
    await caretOn(0);
    await userEvent.keyboard("了");
    await act(() => router.navigate({ to: "/tasks" }));
    expect(taskGroups()).toEqual([["今天", "1", [["買票了", "今天"]]]]);
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([{ title: "買票了" }]);
  });

  test("an emptied title leaves the task its own", async () => {
    const { vault, clock } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await caretOn(0);
    await userEvent.keyboard("{Backspace}{Backspace}{ArrowDown}");
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([]);
    expect(textsOf(".daily-tasks .task-title")).toEqual(["買票"]);
    expect(shown(0)).toBe("- [ ] ");
  });

  test("the tags in a title are in the line as typed, whichever of the two they were typed in", async () => {
    const { clock, text } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await caretOn(0);
    await userEvent.keyboard(" #旅行{ArrowDown}");
    const above = () => textsOf(".daily-tasks :is(.task-title, .task-tag)");
    await expect.poll(above).toEqual(["買票", "#旅行"]);
    // The last row above completes them.
    await userEvent.click(page.getByRole("combobox", { name: "新增任務" }));
    await userEvent.keyboard("訂房 #旅{Enter}{Enter}");
    await expect.poll(above).toEqual(["買票", "#旅行", "訂房", "#旅行"]);
    await renameAbove("買車票 #重要");
    expect(shown(0)).toBe("- [ ] 買車票 #重要");
    await saved(clock);
    expect(text()).toBe("- [ ] 買車票 #重要 ^t-a1\n正文");
  });

  test("a title given above goes to the line, and to every other line of the task", async () => {
    const { vault, clock, text } = await openDaily("- [ ] 買票 ^t-a1\n正文\n1. [ ] 買票 ^t-a1");
    await caretOn(1);
    await renameAbove("買車票");
    expect([shown(0), shown(2)]).toEqual(["- [ ] 買車票", "1. [ ] 買車票"]);
    await clickBox(2);
    expect([shown(0), shown(2)]).toEqual(["- [x] 買車票", "1. [x] 買車票"]);
    await saved(clock);
    expect(text()).toBe("- [x] 買車票 ^t-a1\n正文\n1. [x] 買車票 ^t-a1");
    expect(changesOf(vault, "買票")).toEqual([{ title: "買車票" }, { status: "done" }]);
  });

  test("undo takes back the check made here, the task's too, not the title given above since", async () => {
    const { vault, clock } = await openDaily("- [ ] 買票 ^t-a1\n正文");
    await clickBox(0);
    await renameAbove("買車票");
    await caretOn(1);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(shown(0)).toBe("- [ ] 買車票");
    // Nothing before the check: what came from above is no step of its own.
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(shown(0)).toBe("- [ ] 買車票");
    await saved(clock);
    expect(changesOf(vault, "買票")).toEqual([
      { status: "done" },
      { title: "買車票" },
      { status: "open" },
    ]);
  });

  test("a line whose state the vault's tasks do not have says theirs, when it is opened", async () => {
    const { vault, clock, text } = await openDaily("- [ ] 舊的 ^t-a1", [task({ status: "done" })]);
    await expect.poll(() => shown(0)).toBe("- [x] 買票");
    await saved(clock);
    expect(text()).toBe("- [x] 買票 ^t-a1");
    expect(changesOf(vault, "買票")).toEqual([]);
  });
});
