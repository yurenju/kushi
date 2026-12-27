// A task with others below it (#560): done, cancelled or deleted, what becomes of those.
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { comeBack, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  taskGroups,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { compose, frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

/**
 * 搬家, of today, over 找房子, done, with 看三間 below it; 打包 with 買紙箱;
 * 退租, cancelled; 問房東, deleted, with 要押金 below it. 繳電話費 is under none.
 */
const moving = () => {
  const top = storedTask("搬家", { day: "2026-12-23" });
  const find = storedTask("找房子", { parent: top.id, status: "done" });
  const pack = storedTask("打包", { parent: top.id });
  const ask = storedTask("問房東", { parent: top.id, deleted: true });
  return [
    top,
    find,
    storedTask("看三間", { parent: find.id }),
    pack,
    storedTask("買紙箱", { parent: pack.id, day: "2026-12-24" }),
    storedTask("退租", { parent: top.id, status: "cancelled" }),
    ask,
    storedTask("要押金", { parent: ask.id }),
    storedTask("繳電話費", { day: "2026-12-23" }),
  ];
};

const openTasks = async (tasks = moving(), path = "/tasks") => {
  const vault = vaultOf({
    [TASKS]: tasksFileText(tasks),
    "日記/2026-12-23.md": "喝咖啡。\n",
    ".kushi/settings.json": JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      dailyNotes: { folder: "日記" },
    }),
  });
  const app = await openAppOn(vault, path);
  await expect.poll(taskTitles).not.toEqual([]);
  return app;
};
type App = Awaited<ReturnType<typeof openTasks>>;

const box = (title: string) => page.getByRole("checkbox", { name: title, exact: true });
const question = () => page.getByRole("dialog", { name: "完成「搬家」？" });
const answer = (name: string) => page.getByRole("dialog").getByRole("button", { name });
const inMenu = async (title: string, name: string) => {
  const row = page.getByRole("listitem").filter({ has: box(title) });
  await userEvent.hover(row);
  await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name }));
};

/** What every task got since the start, by its title, once it is written; those with nothing left out. */
const changed = async ({ vault, clock }: App) => {
  clock.advance(1000);
  await expect
    .poll(() => storedFile(vault).tasks.some(({ changes }) => changes.length > 1))
    .toBe(true);
  return Object.fromEntries(
    storedFile(vault).tasks.flatMap(({ title, changes }) =>
      changes.length === 1 ? [] : [[title, changes.slice(1).map(({ set }) => set)]],
    ),
  );
};
/** Nothing was written, though there was time to. */
const expectNothingChanged = async (
  { vault, clock }: App,
  writes: { mock: { calls: unknown[] } },
) => {
  clock.advance(5000);
  await frame();
  expect(writes.mock.calls).toEqual([]);
  expect(storedFile(vault).tasks.every(({ changes }) => changes.length === 1)).toBe(true);
};

describe("done, with some below it still to do", () => {
  test("it asks, saying how many on every level; 一起完成 does them all, in one write", async () => {
    const app = await openTasks();
    const writes = vi.spyOn(app.vault, "writeNote");
    await userEvent.click(box("搬家"));
    await expect.element(question()).toBeVisible();
    await expect.element(question().getByText("底下還有 3 個未完成的任務。")).toBeVisible();
    expect(textsOf("dialog[open] button")).toEqual(["只完成這一個", "一起取消", "一起完成"]);
    await expect.element(box("搬家")).not.toBeChecked();
    await userEvent.click(answer("一起完成"));
    await expect.element(question()).not.toBeInTheDocument();
    await expect.element(box("搬家")).toBeChecked();
    await expect.element(box("搬家")).toHaveFocus();
    // All of them stay where they are until the page is left; 要押金 is under none, its own deleted.
    expect(taskGroups().map(([name, count]) => [name, count])).toEqual([
      ["今天", "1"],
      ["之後", "0"],
      ["沒排日期", "1"],
    ]);
    const done = [{ status: "done" }];
    expect(await changed(app)).toEqual({ 搬家: done, 打包: done, 買紙箱: done, 看三間: done });
    expect(writes).toHaveBeenCalledTimes(1);
  });

  test("一起取消 cancels those below it, 只完成這一個 leaves them", async () => {
    const app = await openTasks();
    await userEvent.click(box("搬家"));
    await userEvent.click(answer("一起取消"));
    const cancelled = [{ status: "cancelled" }];
    expect(await changed(app)).toEqual({
      搬家: [{ status: "done" }],
      打包: cancelled,
      買紙箱: cancelled,
      看三間: cancelled,
    });
    unmountApps();

    const other = await openTasks();
    await userEvent.click(box("搬家"));
    await userEvent.click(answer("只完成這一個"));
    expect(await changed(other)).toEqual({ 搬家: [{ status: "done" }] });
  });

  test("Esc changes nothing, and the focus is where it was", async () => {
    const app = await openTasks();
    const writes = vi.spyOn(app.vault, "writeNote");
    await userEvent.click(box("搬家"));
    await expect.element(question()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(question()).not.toBeInTheDocument();
    await expect.element(box("搬家")).not.toBeChecked();
    await expect.element(box("搬家")).toHaveFocus();
    await expectNothingChanged(app, writes);
  });

  test("a subtask asks the same, in the row of the task it is under", async () => {
    const app = await openTasks();
    await userEvent.click(page.getByRole("button", { name: "搬家，修改標題" }));
    const list = page.getByRole("list", { name: "「搬家」的子任務" });
    await userEvent.click(list.getByRole("checkbox", { name: "打包" }));
    await expect.element(page.getByRole("dialog", { name: "完成「打包」？" })).toBeVisible();
    await userEvent.click(answer("一起完成"));
    await expect.element(list.getByRole("checkbox", { name: "打包" })).toHaveFocus();
    await expect.element(list.getByRole("checkbox", { name: "買紙箱" })).toBeChecked();
    expect(Object.keys(await changed(app))).toEqual(["打包", "買紙箱"]);
  });

  test("in a daily note it asks the same", async () => {
    const app = await openTasks(moving(), `/n/${encodeURIComponent("日記")}/2026-12-23.md`);
    await userEvent.click(box("搬家"));
    await userEvent.click(answer("一起完成"));
    expect(Object.keys(await changed(app)).toSorted()).toEqual(
      ["搬家", "看三間", "打包", "買紙箱"].toSorted(),
    );
  });

  test("in the phone layout it asks in a sheet, from the row and from the task's page", async () => {
    await showOnPhone();
    const app = await openTasks();
    const writes = vi.spyOn(app.vault, "writeNote");
    await userEvent.click(box("搬家"));
    await expect.element(question()).toHaveClass("bottom-sheet");
    await expect.element(question().getByText("底下還有 3 個未完成的任務。")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(question()).not.toBeInTheDocument();
    await expectNothingChanged(app, writes);
    await userEvent.click(page.getByRole("button", { name: /^搬家/ }));
    await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "標成已取消" }));
    await userEvent.click(
      page
        .getByRole("dialog", { name: "取消「搬家」？" })
        .getByRole("menuitem", { name: "一起取消" }),
    );
    expect(Object.keys(await changed(app))).toHaveLength(4);
  });
});

test("cancelled, it asks with two answers", async () => {
  const app = await openTasks();
  await inMenu("搬家", "標成已取消");
  const asked = page.getByRole("dialog", { name: "取消「搬家」？" });
  await expect.element(asked.getByText("底下還有 3 個未完成的任務。")).toBeVisible();
  expect(textsOf("dialog[open] button")).toEqual(["只取消這一個", "一起取消"]);
  await userEvent.click(answer("只取消這一個"));
  expect(await changed(app)).toEqual({ 搬家: [{ status: "cancelled" }] });
  unmountApps();

  const other = await openTasks();
  await inMenu("搬家", "標成已取消");
  await userEvent.click(answer("一起取消"));
  const cancelled = [{ status: "cancelled" }];
  expect(await changed(other)).toEqual({
    搬家: cancelled,
    打包: cancelled,
    買紙箱: cancelled,
    看三間: cancelled,
  });
});

test("with none below it to do nothing is asked; its last subtask done, it stays open", async () => {
  const top = storedTask("搬家", { day: "2026-12-23" });
  const app = await openTasks([
    top,
    storedTask("打包", { parent: top.id, day: "2026-12-23" }),
    storedTask("退租", { parent: top.id, status: "cancelled" }),
  ]);
  await userEvent.click(box("打包"));
  await expect.element(box("打包")).toBeChecked();
  await expect.element(box("搬家")).not.toBeChecked();
  await userEvent.click(box("搬家"));
  await expect.element(box("搬家")).toBeChecked();
  expect(document.querySelector("dialog[open]")).toBeNull();
  // Opened again, those below it are left alone.
  await userEvent.click(box("搬家"));
  await expect.element(box("搬家")).not.toBeChecked();
  expect(await changed(app)).toEqual({
    打包: [{ status: "done" }],
    搬家: [{ status: "done" }, { status: "open" }],
  });
});

describe("deleted", () => {
  const notice = () => page.getByText("已刪除「搬家」和底下 5 個任務");
  const isDeleted = (vault: MemoryVault) =>
    storedFile(vault)
      .tasks.filter((task) => task.changes.findLast(({ set }) => "deleted" in set)?.set["deleted"])
      .map(({ title }) => title);

  test("every one below it goes too, and 復原 brings back those, not one deleted before", async () => {
    const app = await openTasks();
    const writes = vi.spyOn(app.vault, "writeNote");
    await inMenu("搬家", "刪除");
    await expect.element(notice()).toBeVisible();
    expect(document.querySelector("dialog[open]")).toBeNull();
    // 要押金 was under a deleted one: under none, as it is shown.
    expect(taskTitles()).toEqual(["繳電話費", "要押金"]);
    await expect.element(box("繳電話費")).toHaveFocus();
    app.clock.advance(1000);
    await expect.poll(() => isDeleted(app.vault)).toHaveLength(7);
    expect(writes).toHaveBeenCalledTimes(1);

    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.element(box("搬家")).toHaveFocus();
    await expect.element(notice()).not.toBeInTheDocument();
    app.clock.advance(1000);
    await expect.poll(() => isDeleted(app.vault)).toEqual(["問房東"]);
    expect(changesOf(app.vault, "打包")).toEqual([{ deleted: true }, { deleted: false }]);
    expect(changesOf(app.vault, "問房東")).toEqual([]);
  });

  test("the focus goes past those that went with it", async () => {
    const top = storedTask("搬家", { day: "2026-12-23" });
    await openTasks([
      top,
      storedTask("打包", { parent: top.id, day: "2026-12-23" }),
      storedTask("繳電話費", { day: "2026-12-24" }),
    ]);
    await inMenu("搬家", "刪除");
    await expect.element(box("繳電話費")).toHaveFocus();
  });

  test("復原 leaves what was done to them elsewhere meanwhile", async () => {
    const app = await openTasks();
    await inMenu("搬家", "刪除");
    app.clock.advance(1000);
    await expect.poll(() => isDeleted(app.vault)).toHaveLength(7);
    // Another device renamed 打包, and brought 買紙箱 back and deleted it again.
    const at = (minute: number) => new Date(2026, 11, 23, 9, minute).toISOString();
    const made = (id: string, minute: number, set: Record<string, unknown>) => ({
      id,
      at: at(minute),
      set,
    });
    const reads = vi.spyOn(app.vault, "readNote");
    app.vault.writeOutside(
      TASKS,
      tasksFileText(
        storedFile(app.vault).tasks.map((task) => ({
          ...task,
          changes: [
            ...task.changes,
            ...(task.title === "打包" ? [made("x-1", 5, { title: "打包行李" })] : []),
            ...(task.title === "買紙箱"
              ? [made("x-2", 5, { deleted: false }), made("x-3", 6, { deleted: true })]
              : []),
          ],
        })),
      ),
    );
    comeBack();
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await frame();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    app.clock.advance(1000);
    await expect.poll(() => isDeleted(app.vault)).toEqual(["買紙箱", "問房東"]);
    const pack = storedFile(app.vault).tasks.find(({ title }) => title === "打包行李");
    expect(pack ?? panic("no 打包行李")).not.toHaveProperty("deleted", true);
  });

  test("one with none below it says only that", async () => {
    await openTasks();
    await inMenu("繳電話費", "刪除");
    await expect.element(page.getByText("已刪除「繳電話費」", { exact: true })).toBeVisible();
  });
});

describe("in a note", () => {
  const NOTE = "搬家.md";
  const TEXT = "- [ ] 搬家 ^t-top\n- [ ] 打包 ^t-pack\n正文";
  const tasks = () => [
    { ...storedTask("搬家"), id: "t-top" },
    { ...storedTask("打包", { parent: "t-top" }), id: "t-pack" },
    { ...storedTask("買紙箱", { parent: "t-pack" }), id: "t-box" },
    { ...storedTask("退租", { parent: "t-top", deleted: true }), id: "t-gone" },
  ];
  const line = (index: number): HTMLElement =>
    document.querySelectorAll<HTMLElement>(".kushi-line")[index] ?? panic(`no line ${index}`);
  const shown = () => textsOf(".kushi-line");
  const tags = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>(".kushi-task-tag"),
      ({ dataset }) => dataset["text"],
    );
  const openNote = async (text = TEXT, stored = tasks()) => {
    const vault = vaultOf({ [NOTE]: text, [TASKS]: tasksFileText(stored) });
    const app = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
    await expect.poll(tags).not.toEqual([]);
    const save = async () => {
      app.clock.advance(1500);
      await frame();
    };
    return { ...app, save, text: () => vault.textOf(NOTE) };
  };
  const clickBox = async (index: number) => {
    const mark = line(index).querySelector(".kushi-task-mark") ?? panic(`line ${index} has no box`);
    const { width, right: gap } = getComputedStyle(mark, "::before");
    const { right, top, bottom } = mark.getBoundingClientRect();
    await mouse.click(right - parseFloat(gap) - parseFloat(width) / 2, (top + bottom) / 2);
  };
  const caretOn = async (index: number) => {
    const { left, top } = line(index).getBoundingClientRect();
    await mouse.click(left + 30, top + 10);
    await userEvent.keyboard("{End}");
  };
  const undo = () => userEvent.keyboard("{Control>}z{/Control}");
  const redo = () => userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  const status = (vault: MemoryVault) =>
    Object.fromEntries(storedFile(vault).tasks.map((task) => [task.title, task.status]));

  test("a box pressed asks first; 一起完成 checks it and those below, undo opens only it", async () => {
    const { vault, save, text } = await openNote();
    await clickBox(0);
    await expect.element(question()).toBeVisible();
    // Nothing is in the note meanwhile, for another device to take for an answer.
    await save();
    expect(text()).toBe(TEXT);
    await userEvent.click(answer("一起完成"));
    expect(shown()).toEqual(["- [x] 搬家", "- [x] 打包", "正文"]);
    await save();
    expect(status(vault)).toEqual({ 搬家: "done", 打包: "done", 買紙箱: "done", 退租: "open" });
    expect(changesOf(vault, "搬家")).toEqual([{ status: "done" }]);
    await caretOn(2);
    await undo();
    expect(shown()).toEqual(["- [ ] 搬家", "- [x] 打包", "正文"]);
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "open", 打包: "done", 買紙箱: "done" });
  });

  test("Esc leaves the note and the task as they were, with no step to undo", async () => {
    const { vault, save, text } = await openNote();
    await caretOn(2);
    await userEvent.keyboard("寫");
    await clickBox(0);
    await expect.element(question()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(question()).not.toBeInTheDocument();
    expect(shown()).toEqual(["- [ ] 搬家", "- [ ] 打包", "正文寫"]);
    // The text has the focus again, where the caret was.
    await userEvent.keyboard("字");
    expect(shown()[2]).toBe("正文寫字");
    await undo();
    await undo();
    expect(shown()).toEqual(["- [ ] 搬家", "- [ ] 打包", "正文"]);
    await save();
    expect(text()).toBe(TEXT);
    expect(changesOf(vault, "搬家")).toEqual([]);
  });

  test("its box typed in asks the same", async () => {
    const { vault, save } = await openNote();
    await caretOn(0);
    await userEvent.keyboard("{Home}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Delete}-");
    await expect.element(page.getByRole("dialog", { name: "取消「搬家」？" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => shown()[0]).toBe("- [ ] 搬家");
    await userEvent.keyboard("{Backspace}x");
    await userEvent.click(answer("只完成這一個"));
    expect(shown()).toEqual(["- [x] 搬家", "- [ ] 打包", "正文"]);
    // Where the caret goes on from.
    await userEvent.keyboard("{End}了{ArrowDown}");
    await save();
    expect(changesOf(vault, "搬家")).toEqual([{ status: "done" }, { title: "搬家了" }]);
    expect(changesOf(vault, "打包")).toEqual([]);
  });

  test.runIf(inChromium)("typed with an input method too", async () => {
    const { vault, save } = await openNote();
    await caretOn(0);
    await userEvent.keyboard("{Home}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Delete}");
    await compose("x");
    await cdp().send("Input.insertText", { text: "x" });
    await expect.element(question()).toBeVisible();
    expect(shown()[0]).toBe("- [ ] 搬家");
    await userEvent.click(answer("一起取消"));
    expect(shown()).toEqual(["- [x] 搬家", "- [-] 打包", "正文"]);
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "cancelled", 買紙箱: "cancelled" });
  });

  /** Pastes `text` at the caret. */
  const paste = (text: string) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", text);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    document.activeElement?.dispatchEvent(event);
  };
  const asked = () => textsOf("dialog[open] .dialog-title");

  test("a finished line pasted where the note had none of its task follows it, asking nothing", async () => {
    const { vault, save, text } = await openNote("- [ ] 打包 ^t-pack\n正文");
    await caretOn(1);
    paste("\n- [x] 搬家 ^t-top");
    await expect.poll(shown).toEqual(["- [ ] 打包", "正文", "- [ ] 搬家"]);
    await frame();
    expect(asked()).toEqual([]);
    await save();
    expect(text()).toBe("- [ ] 打包 ^t-pack\n正文\n- [ ] 搬家 ^t-top");
    expect(changesOf(vault, "搬家")).toEqual([]);
  });

  test("what is pasted with a finished line is in the note while it asks, and stays", async () => {
    const { vault, save } = await openNote();
    await caretOn(2);
    paste("\n甲\n- [x] 搬家 ^t-top\n乙");
    await expect.element(question()).toBeVisible();
    const pasted = ["- [ ] 搬家", "- [ ] 打包", "正文", "甲", "- [ ] 搬家", "乙"];
    expect(shown()).toEqual(pasted);
    // Another device finishes 打包 meanwhile, which changes its line.
    vault.writeOutside(
      TASKS,
      tasksFileText(
        tasks().map((task) =>
          task.id === "t-pack"
            ? {
                ...task,
                changes: [
                  ...task.changes,
                  { id: "x-1", at: "2026-12-22T01:00:00.000Z", set: { status: "done" } },
                ],
              }
            : task,
        ),
      ),
    );
    comeBack();
    await expect.poll(() => shown()[1]).toBe("- [x] 打包");
    await userEvent.click(answer("一起完成"));
    expect(shown()).toEqual(["- [x] 搬家", "- [x] 打包", "正文", "甲", "- [x] 搬家", "乙"]);
    await undo();
    expect(shown()).toEqual(["- [ ] 搬家", "- [x] 打包", "正文", "甲", "- [ ] 搬家", "乙"]);
    await undo();
    expect(shown()).toEqual(["- [ ] 搬家", "- [x] 打包", "正文"]);
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "open", 打包: "done", 買紙箱: "done" });
  });

  test("the same task on two pasted lines is asked about once, and the next one after it", async () => {
    const { vault, save } = await openNote(TEXT, [
      ...tasks(),
      { ...storedTask("找人幫忙", { parent: "t-top" }), id: "t-help" },
    ]);
    const writes = vi.spyOn(vault, "writeNote");
    await caretOn(2);
    paste("\n- [x] 搬家 ^t-top\n- [x] 搬家 ^t-top\n- [x] 打包 ^t-pack");
    // 買紙箱 and 找人幫忙, not 打包: that is finished by the same paste.
    await expect.element(question().getByText("底下還有 2 個未完成的任務。")).toBeVisible();
    await userEvent.click(answer("只完成這一個"));
    await expect.poll(asked).toEqual(["完成「打包」？"]);
    await expect
      .element(page.getByRole("dialog").getByText("底下還有 1 個未完成的任務。"))
      .toBeVisible();
    await userEvent.click(answer("一起取消"));
    await frame();
    expect(asked()).toEqual([]);
    await save();
    expect(status(vault)).toMatchObject({
      搬家: "done",
      打包: "done",
      買紙箱: "cancelled",
      找人幫忙: "open",
    });
    for (const title of ["搬家", "打包", "買紙箱"]) {
      expect(changesOf(vault, title)).toHaveLength(1);
    }
    expect(writes.mock.calls.filter(([path]) => path === TASKS)).toHaveLength(1);
  });

  test("what the first answer settles is not asked about again", async () => {
    const { vault, save } = await openNote(TEXT, [
      ...tasks(),
      { ...storedTask("找人幫忙", { parent: "t-top" }), id: "t-help" },
    ]);
    await caretOn(2);
    paste("\n- [x] 搬家 ^t-top\n- [x] 打包 ^t-pack");
    await userEvent.click(answer("一起取消"));
    await frame();
    expect(asked()).toEqual([]);
    await save();
    expect(status(vault)).toMatchObject({
      搬家: "done",
      打包: "done",
      買紙箱: "cancelled",
      找人幫忙: "cancelled",
    });
    expect(changesOf(vault, "買紙箱")).toEqual([{ status: "cancelled" }]);
  });

  test("two asked about in the phone layout, one sheet after the other", async () => {
    await showOnPhone();
    const { vault, save } = await openNote();
    await caretOn(2);
    paste("\n- [x] 搬家 ^t-top\n- [x] 打包 ^t-pack");
    const choose = (title: string, name: string) =>
      userEvent.click(
        page.getByRole("dialog", { name: `完成「${title}」？` }).getByRole("menuitem", { name }),
      );
    await choose("搬家", "只完成這一個");
    await choose("打包", "一起完成");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "done", 買紙箱: "done" });
  });

  test("finished together with all below it, it asks nothing", async () => {
    const { vault, save } = await openNote(`${TEXT}\n- [ ] 買紙箱 ^t-box`);
    await caretOn(2);
    paste("\n- [x] 搬家 ^t-top\n- [x] 打包 ^t-pack\n- [x] 買紙箱 ^t-box");
    await frame();
    expect(asked()).toEqual([]);
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "done", 買紙箱: "done" });
  });

  describe("checked before the tasks are read", () => {
    const checkedEarly = async () => {
      const memory = vaultOf({ [NOTE]: TEXT, [TASKS]: tasksFileText(tasks()) });
      const read = Promise.withResolvers<void>();
      const vault: MemoryVault = {
        ...memory,
        readNote: async (path) => {
          if (path === TASKS) await read.promise;
          return memory.readNote(path);
        },
      };
      const { clock } = await openAppOn(vault, `/n/${encodeURIComponent(NOTE)}`);
      await expect.poll(shown).toHaveLength(3);
      await clickBox(0);
      expect(shown()[0]).toBe("- [x] 搬家");
      expect(asked()).toEqual([]);
      read.resolve();
      await expect.element(question()).toBeVisible();
      expect(shown()[0]).toBe("- [ ] 搬家");
      const save = async () => {
        clock.advance(1500);
        await frame();
      };
      return { vault: memory, save };
    };

    test("it asks once they are", async () => {
      const { vault, save } = await checkedEarly();
      await userEvent.click(answer("一起完成"));
      expect(shown()).toEqual(["- [x] 搬家", "- [x] 打包", "正文"]);
      await save();
      expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "done", 買紙箱: "done" });
      expect(changesOf(vault, "搬家")).toEqual([{ status: "done" }]);
    });

    test("and Esc leaves it open", async () => {
      const { vault, save } = await checkedEarly();
      await userEvent.keyboard("{Escape}");
      await expect.element(question()).not.toBeInTheDocument();
      await save();
      expect(shown()).toEqual(["- [ ] 搬家", "- [ ] 打包", "正文"]);
      expect([vault.textOf(NOTE), changesOf(vault, "搬家")]).toEqual([TEXT, []]);
    });
  });

  test("the note changed from outside while it asks: the answer still counts", async () => {
    const { vault, save } = await openNote();
    await clickBox(0);
    await expect.element(question()).toBeVisible();
    vault.writeOutside(NOTE, `先寫的\n${TEXT}`);
    comeBack();
    await expect.poll(() => shown()[0]).toBe("先寫的");
    await userEvent.click(answer("一起完成"));
    await expect.poll(shown).toEqual(["先寫的", "- [x] 搬家", "- [x] 打包", "正文"]);
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "done", 買紙箱: "done" });
  });

  test("checked outside Kushi, it changes alone and asks nothing", async () => {
    const { vault, save } = await openNote();
    await save();
    vault.writeOutside(NOTE, TEXT.replace("[ ]", "[x]"));
    comeBack();
    await expect.poll(() => shown()[0]).toBe("- [x] 搬家");
    expect(document.querySelector("dialog[open]")).toBeNull();
    await save();
    expect(status(vault)).toMatchObject({ 搬家: "done", 打包: "open", 買紙箱: "open" });
  });

  /** Opens the menu of the line from what follows its text, and chooses `name`. */
  const chooseOn = async (index: number, name: string | RegExp) => {
    const tag = line(index).querySelector(".kushi-task-tag") ?? panic("no tag");
    const { left, right, top, bottom, width } = tag.getBoundingClientRect();
    await mouse.click(width === 0 ? right + 20 : (left + right) / 2 + 4, (top + bottom) / 2);
    await page.getByRole("menuitem", { name }).click();
  };
  const unlink = () => chooseOn(0, "變回勾選框");
  const deleted = (vault: MemoryVault) =>
    storedFile(vault)
      .tasks.filter((task) => "deleted" in task && task.deleted === true)
      .map(({ title }) => title);
  const notice = () => page.getByText("已刪除「搬家」和底下 2 個任務");

  test("變回勾選框 deletes those below too; undo brings them all back, redo deletes them again", async () => {
    const { vault, save, text } = await openNote();
    await caretOn(2);
    await unlink();
    await expect.element(notice()).toBeVisible();
    await save();
    expect(deleted(vault)).toEqual(["搬家", "打包", "買紙箱", "退租"]);
    expect(text()).toBe(TEXT.replace(" ^t-top", ""));
    await undo();
    await expect.element(notice()).not.toBeInTheDocument();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(TEXT);
    await redo();
    await expect.element(notice()).toBeVisible();
    await save();
    expect(deleted(vault)).toEqual(["搬家", "打包", "買紙箱", "退租"]);
    await undo();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
  });

  test("變回勾選框, and 復原 in the notice: the line is a task line again", async () => {
    const { vault, save, text } = await openNote();
    await unlink();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(TEXT);
  });

  const undoInNotice = () => userEvent.click(page.getByRole("button", { name: "復原" }));

  test("復原 links the line again after an undo and a redo too", async () => {
    const { vault, save, text } = await openNote();
    await caretOn(2);
    await unlink();
    await undo();
    await redo();
    await undoInNotice();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(TEXT);
  });

  test("復原 links the line again when 變成任務 was undone, others put below it since", async () => {
    const { vault, clock, save, text } = await openNote("- [ ] 繳電話費\n正文");
    await caretOn(1);
    await caretOn(0);
    await chooseOn(0, "不排日期");
    await save();
    const made = storedFile(vault).tasks.at(-1) ?? panic("no task made");
    const linked = `- [ ] 繳電話費 ^${made.id}\n正文`;
    expect(text()).toBe(linked);
    vault.writeOutside(
      TASKS,
      tasksFileText([...storedFile(vault).tasks, storedTask("找帳單", { parent: made.id })]),
    );
    const reads = vi.spyOn(vault, "readNote");
    comeBack();
    await expect.poll(() => reads.mock.calls.map(([path]) => path)).toContain(TASKS);
    await frame();
    await undo();
    await expect.element(page.getByText("已刪除「繳電話費」和底下 1 個任務")).toBeVisible();
    await undoInNotice();
    clock.advance(1500);
    await frame();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(linked);
  });

  test("復原 links the line again in a note read again since", async () => {
    const { vault, save, text } = await openNote();
    await unlink();
    await save();
    vault.writeOutside(NOTE, `先寫的\n${text()}`);
    comeBack();
    await expect.poll(() => shown()[0]).toBe("先寫的");
    await undoInNotice();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(`先寫的\n${TEXT}`);
  });

  test("one of them made a task again in between: undone too, all of them are back", async () => {
    const { vault, save, text } = await openNote();
    await caretOn(2);
    await unlink();
    await caretOn(1);
    await chooseOn(1, /明天/);
    await save();
    expect(deleted(vault)).toEqual(["搬家", "買紙箱", "退租"]);
    await undo();
    await save();
    expect(deleted(vault)).toEqual(["搬家", "打包", "買紙箱", "退租"]);
    await undo();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    expect(text()).toBe(TEXT);
  });

  test("a redo that found them deleted elsewhere already is undone without bringing any back", async () => {
    const { vault, save } = await openNote();
    await caretOn(2);
    await unlink();
    await undo();
    await save();
    expect(deleted(vault)).toEqual(["退租"]);
    vault.writeOutside(
      TASKS,
      tasksFileText(
        storedFile(vault).tasks.map((task) => ({
          ...task,
          deleted: true,
          changes: [
            ...task.changes,
            { id: `x-${task.id}`, at: "2026-12-23T12:00:00.000Z", set: { deleted: true } },
          ],
        })),
      ),
    );
    comeBack();
    await expect.poll(tags).toEqual([undefined, undefined]);
    await redo();
    await undo();
    await save();
    expect(deleted(vault)).toEqual(["搬家", "打包", "買紙箱", "退租"]);
  });
});
