// The tasks of the day above the text of a daily note (每日筆記).
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { inChromium } from "../editor/view/testing.ts";
import { comeBack, emulateTouchScreen, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

afterEach(unmountApps);

const TASKS = ".kushi/tasks.json";
const SETTINGS = ".kushi/settings.json";
const TODAY = "日記/2026/2026-12-23.md";
const MONDAY = "日記/2026/2026-12-21.md";
const TEXT = "# 早上\n\n喝咖啡。\n";

const settings = (folder: string) =>
  JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder },
  });

/** A task made as open, then given `status` at `at`. */
const ended = (title: string, day: string | null, status: string, at: Date): StoredTask => {
  const made = storedTask(title, day === null ? {} : { day });
  const change = { id: `${made.id}-ended`, at: at.toISOString(), set: { status } };
  return { ...made, status, changes: [...made.changes, change] };
};

const addressOfNote = (path: string) => `/n/${path.split("/").map(encodeURIComponent).join("/")}`;

/** Opens `note` in a vault whose daily notes are in 日記, with these tasks. */
const openNote = async (
  tasks: readonly StoredTask[] = [],
  note = TODAY,
  files: Readonly<Record<string, string>> = {},
) => {
  const vault = vaultOf({
    [TODAY]: TEXT,
    [MONDAY]: TEXT,
    [SETTINGS]: settings("日記"),
    ...(tasks.length === 0 ? {} : { [TASKS]: tasksFileText(tasks) }),
    ...files,
  });
  const app = await openAppOn(vault, addressOfNote(note));
  await expect.poll(editorText).not.toBe("");
  return app;
};

const editorText = () => document.querySelector(".kushi-editor")?.textContent ?? "";
const list = () => page.getByRole("region", { name: /^任務，/ });
const input = () => page.getByRole("textbox", { name: "新增任務" });
const boxOf = (title: string) => page.getByRole("checkbox", { name: title });
const rowOf = (title: string) => list().getByRole("listitem").filter({ hasText: title });
/** The rows as they show: each one's title and the day it says. */
const rows = () =>
  Array.from(document.querySelectorAll(".daily-tasks .task-row"), (row) => {
    const date = row.querySelector(".task-date");
    const said = date !== null && getComputedStyle(date).opacity !== "0";
    return [row.querySelector(".task-title")?.textContent, said ? date.textContent : ""];
  });
const statusOf = (vault: MemoryVault, title: string) =>
  storedFile(vault).tasks.find((task) => task.title === title)?.status;

describe("which note has them", () => {
  test("a daily one: the weekday beside its name, the tasks between that and the text", async () => {
    await openNote([storedTask("訂旅館", { day: "2026-12-23" })]);
    await expect.element(list()).toHaveAccessibleName("任務，1 個未完成");
    expect(textsOf(".note-name-weekday")).toEqual(["週三"]);
    const [name, tasks, text] = [".note-name", ".daily-tasks", ".kushi-editor"].map((part) =>
      document.querySelector(part)?.getBoundingClientRect(),
    );
    expect(name?.bottom).toBeLessThanOrEqual(tasks?.top ?? 0);
    expect(tasks?.bottom).toBeLessThanOrEqual(text?.top ?? 0);
  });

  test.each([
    ["outside the folder", "2026-12-23.md", {}],
    ["with no such date", "日記/2026-02-30.md", {}],
    ["while no folder is set", TODAY, { [SETTINGS]: "" }],
    ["second by path for its day", TODAY, { "日記/2025/2026-12-23.md": "甲\n" }],
  ])("one %s is a plain note", async (_, note, files) => {
    const { vault } = await openNote([storedTask("訂旅館", { day: "2026-12-23" })], note, {
      [note]: TEXT,
      ...files,
    });
    await expect.element(page.getByText("喝咖啡。")).toBeVisible();
    // Time for the settings to be read and the vault listed.
    await expect.poll(() => vault.textOf(note)).toBe(TEXT);
    await new Promise((done) => {
      setTimeout(done, 100);
    });
    await expect.element(list()).not.toBeInTheDocument();
    expect(textsOf(".note-name-weekday")).toEqual([]);
  });
});

describe("which tasks", () => {
  const at = (day: number) => new Date(2026, 11, day, 8);
  const tasks = [
    storedTask("今天的", { day: "2026-12-23" }),
    storedTask("沒日期"),
    storedTask("明天的", { day: "2026-12-24" }),
    storedTask("過期的", { day: "2026-12-21" }),
    ended("遲做完", "2026-12-21", "done", at(23)),
    ended("今天取消", "2026-12-23", "cancelled", at(22)),
    ended("沒排就做完", null, "done", at(23)),
    ended("早做完", "2026-12-23", "done", at(21)),
    storedTask("刪掉的", { day: "2026-12-23", deleted: true }),
  ];

  test("on today's: the overdue ones first, then all planned for or done today", async () => {
    await openNote(tasks);
    await expect.poll(rows).toEqual([
      ["過期的", "12/21 過期"],
      ["遲做完", "12/21"],
      ["今天的", ""],
      ["今天取消", ""],
      ["沒排就做完", ""],
      ["早做完", ""],
    ]);
    await expect.element(list()).toHaveAccessibleName("任務，2 個未完成");
    expect(textsOf(".daily-tasks .task-group-count")).toEqual(["2"]);
  });

  test("on another day's: those planned for or done on it, a late one on both", async () => {
    await openNote(tasks, MONDAY);
    await expect.poll(rows).toEqual([
      ["過期的", ""],
      ["遲做完", ""],
      ["早做完", "今天"],
    ]);
  });

  test("with none, only the row that adds one", async () => {
    await openNote();
    await expect.element(input()).toBeVisible();
    await expect.element(list()).toHaveAccessibleName("任務，0 個未完成");
    expect(rows()).toEqual([]);
  });

  test("after midnight, those not done stay as overdue ones no more: the note is yesterday's", async () => {
    const { clock } = await openNote([
      storedTask("過期的", { day: "2026-12-21" }),
      storedTask("今天的", { day: "2026-12-23" }),
    ]);
    await expect.poll(taskTitles).toEqual(["過期的", "今天的"]);
    clock.advance(15 * 60 * 60 * 1000);
    await expect.poll(taskTitles).toEqual(["今天的"]);
    expect(textsOf(".note-name")).toEqual(["2026-12-23"]);
  });
});

describe("what is done to them", () => {
  test("finished and cancelled, they stay where they are, there again the next time", async () => {
    const { vault, router } = await openNote([
      storedTask("過期甲", { day: "2026-12-21" }),
      storedTask("過期乙", { day: "2026-12-22" }),
      storedTask("今天的", { day: "2026-12-23" }),
    ]);
    await userEvent.click(boxOf("過期甲"));
    await userEvent.hover(rowOf("過期乙"));
    await userEvent.click(rowOf("過期乙").getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "標成已取消" }));
    const all = ["過期甲", "過期乙", "今天的"];
    expect(taskTitles()).toEqual(all);
    await expect.element(list()).toHaveAccessibleName("任務，1 個未完成");
    await router.navigate({ to: "/n/$", params: { _splat: "想法.md" } });
    await expect.element(list()).not.toBeInTheDocument();
    await expect.poll(() => statusOf(vault, "過期甲")).toBe("done");
    expect(statusOf(vault, "過期乙")).toBe("cancelled");
    await router.navigate({ to: "/n/$", params: { _splat: TODAY } });
    await expect.poll(taskTitles).toEqual(all);
  });

  test("a title edited, a day changed, one deleted and put back, as on the task page", async () => {
    const { vault, router } = await openNote([
      storedTask("甲", { day: "2026-12-23" }),
      storedTask("乙", { day: "2026-12-23" }),
      storedTask("丙", { day: "2026-12-23" }),
    ]);
    await userEvent.click(page.getByRole("button", { name: "甲，修改標題" }));
    await userEvent.keyboard("一{Enter}");
    await expect.poll(taskTitles).toEqual(["甲一", "乙", "丙"]);

    await userEvent.hover(rowOf("甲一"));
    await userEvent.click(page.getByRole("button", { name: "今天，「甲一」的日期" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/ }));
    await expect.poll(taskTitles).toEqual(["乙", "丙"]);
    // Its row is gone: the focus is on the next one.
    await expect.element(boxOf("乙")).toHaveFocus();

    await userEvent.hover(rowOf("丙"));
    await userEvent.click(rowOf("丙").getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.poll(taskTitles).toEqual(["乙"]);
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(taskTitles).toEqual(["乙", "丙"]);
    await router.navigate({ to: "/tasks" });
    await expect
      .poll(() => changesOf(vault, "甲"))
      .toEqual([{ title: "甲一" }, { day: "2026-12-24" }]);
  });

  test("reopened on the day it was done but not planned for, it goes, the focus to the next", async () => {
    await openNote(
      [
        ended("遲做完", "2026-12-19", "done", new Date(2026, 11, 21, 8)),
        storedTask("過期的", { day: "2026-12-21" }),
      ],
      MONDAY,
    );
    await expect.poll(taskTitles).toEqual(["遲做完", "過期的"]);
    await userEvent.click(boxOf("遲做完"));
    await expect.poll(taskTitles).toEqual(["過期的"]);
    await expect.element(boxOf("過期的")).toHaveFocus();
  });

  test("a new one is on the note's day, Enter after Enter; Quick Add's still on none", async () => {
    const { vault, router } = await openNote([], MONDAY);
    await userEvent.click(input());
    await userEvent.keyboard("買票{Enter}打包{Enter}   {Enter}");
    await expect.poll(taskTitles).toEqual(["買票", "打包"]);
    await expect.element(input()).toHaveFocus();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    await userEvent.keyboard("想到的{Enter}");
    await router.navigate({ to: "/tasks" });
    await expect
      .poll(() => storedFile(vault).tasks.map(({ title, day }) => [title, day]))
      .toEqual([
        ["買票", "2026-12-21"],
        ["打包", "2026-12-21"],
        ["想到的", null],
      ]);
  });
});

/** Whether the top bar has faded, as it does while the note is typed in. */
const immersed = () => document.querySelector('[data-immersed="true"]') !== null;

test("the note's file, its caret and its undo know nothing of them, and the top bar stays", async () => {
  const { vault, clock } = await openNote([storedTask("訂旅館", { day: "2026-12-23" })]);
  await userEvent.click(page.getByText("喝咖啡。"));
  await userEvent.keyboard("{End}好喝。");
  expect(immersed()).toBe(true);
  clock.advance(60_000);
  await expect.poll(() => vault.textOf(TODAY)).toBe("# 早上\n\n喝咖啡。好喝。\n");
  await userEvent.hover(list());
  await userEvent.click(boxOf("訂旅館"));
  await userEvent.click(input());
  await userEvent.keyboard("買票{Enter}");
  await expect.poll(taskTitles).toEqual(["訂旅館", "買票"]);
  expect(immersed()).toBe(false);
  expect(vault.textOf(TODAY)).toBe("# 早上\n\n喝咖啡。好喝。\n");
  // Back in the note, undo takes back what was typed there, nothing else.
  await userEvent.click(page.getByText("喝咖啡。好喝。"));
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  clock.advance(60_000);
  await expect.poll(() => vault.textOf(TODAY)).toBe(TEXT);
  expect(taskTitles()).toEqual(["訂旅館", "買票"]);

  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  expect(getSelection()?.toString()).not.toContain("訂旅館");
});

describe("a tasks file that cannot be changed", () => {
  test("says why in the last row's place; the note is still written", async () => {
    const { vault, clock } = await openNote([], TODAY, { [TASKS]: "{ 壞了" });
    await expect.element(list().getByRole("alert")).toMatchTextContent(/讀不懂任務檔案/);
    await expect.element(input()).not.toBeInTheDocument();
    await userEvent.click(page.getByText("喝咖啡。"));
    await userEvent.keyboard("{End}好喝。");
    clock.advance(60_000);
    await expect.poll(() => vault.textOf(TODAY)).toBe("# 早上\n\n喝咖啡。好喝。\n");
    expect(vault.textOf(TASKS)).toBe("{ 壞了");
    vault.writeOutside(TASKS, tasksFileText([storedTask("訂旅館", { day: "2026-12-23" })]));
    await userEvent.click(list().getByRole("button", { name: "再試一次" }));
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
  });
});

test("the folder changed elsewhere, the open note has them or not, the text as it was", async () => {
  const { vault } = await openNote([storedTask("訂旅館", { day: "2026-12-23" })]);
  await expect.element(list()).toBeVisible();
  const editor = document.querySelector(".kushi-editor");
  vault.writeOutside(SETTINGS, settings("專案"));
  comeBack();
  await expect.element(list()).not.toBeInTheDocument();
  vault.writeOutside(SETTINGS, settings("日記"));
  comeBack();
  await expect.element(list()).toBeVisible();
  expect(document.querySelector(".kushi-editor")).toBe(editor);
});

test.runIf(inChromium)(
  "on a phone, all there is to tap is 44px, and the title opens the sheet",
  async () => {
    await emulateTouchScreen();
    await showOnPhone(320, 640);
    await openNote([
      storedTask("過期的", { day: "2026-12-21" }),
      storedTask("今天的", { day: "2026-12-23" }),
    ]);
    await expect.poll(rows).toEqual([
      ["過期的", "12/21 過期"],
      ["今天的", ""],
    ]);
    const toTap = document.querySelectorAll(".daily-tasks :is(button, label)");
    expect(toTap).toHaveLength(5);
    for (const each of toTap) {
      const { width, height } = each.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    expect(document.documentElement.scrollWidth).toBe(innerWidth);

    await userEvent.click(page.getByRole("button", { name: /^今天的/ }));
    const sheet = page.getByRole("dialog", { name: "編輯任務" });
    await userEvent.click(sheet.getByRole("button", { name: "明天" }));
    await expect.poll(taskTitles).toEqual(["過期的"]);
    await userEvent.click(input());
    await userEvent.keyboard("買票{Enter}");
    await expect.poll(taskTitles).toEqual(["過期的", "買票"]);
  },
);
