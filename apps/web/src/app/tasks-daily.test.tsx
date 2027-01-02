// The tasks of the day above the text of a daily note (每日筆記).
import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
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
  // Where another test left it, it could be over a row, which then says its day.
  await mouse.move(0, 0);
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
const input = () => page.getByRole("combobox", { name: "新增任務" });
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
    ["second by path for its day", TODAY, { "日記/2025/2026-12-23.md": "甲\n" }],
  ])("one %s is a plain note", async (_, note, files) => {
    // From one that has them, so that the folder and the vault's files are known.
    const { router } = await openNote([], MONDAY, { [note]: "只有這篇。\n", ...files });
    await expect.element(list()).toBeVisible();
    await router.navigate({ to: "/n/$", params: { _splat: note } });
    await expect.element(page.getByText("只有這篇。")).toBeVisible();
    await expect.element(list()).not.toBeInTheDocument();
    expect(textsOf(".note-name-weekday")).toEqual([]);
  });

  test.each([
    ["no settings file", {}],
    [
      "no folder in it",
      { [SETTINGS]: '{"version":1,"changedAt":"2026-12-20T09:00:00Z","dailyNotes":{}}' },
    ],
  ])("with %s, every note is a plain one", async (_, files) => {
    const { router } = await openAppOn(vaultOf({ [TODAY]: TEXT, ...files }), "/settings");
    // Said once the file has been looked for.
    await expect.element(page.getByRole("button", { name: "目錄 還沒選 選擇…" })).toBeEnabled();
    await router.navigate({ to: "/n/$", params: { _splat: TODAY } });
    await expect.element(page.getByText("喝咖啡。")).toBeVisible();
    await expect.element(list()).not.toBeInTheDocument();
  });

  test("until the vault is listed, one that may be the second for its day has none", async () => {
    const vault = vaultOf({
      [TODAY]: TEXT,
      "日記/2025/2026-12-23.md": "甲\n",
      [SETTINGS]: settings("日記"),
    });
    const { listTree, readNote } = vault;
    const listed = Promise.withResolvers<undefined>();
    let settingsRead = false;
    vi.spyOn(vault, "listTree").mockImplementation(async () => {
      await listed.promise;
      return listTree();
    });
    vi.spyOn(vault, "readNote").mockImplementation(async (path) => {
      const read = await readNote(path);
      settingsRead ||= path === SETTINGS;
      return read;
    });
    await openAppOn(vault, addressOfNote(TODAY));
    await expect.element(page.getByText("喝咖啡。")).toBeVisible();
    await expect.poll(() => settingsRead).toBe(true);
    await expect.element(list()).not.toBeInTheDocument();
    listed.resolve(undefined);
    await expect.element(page.getByRole("complementary").getByText("想法").first()).toBeVisible();
    await expect.element(list()).not.toBeInTheDocument();
  });

  test("opened from the note list, a link and the quick switcher alike", async () => {
    const { router } = await openNote([storedTask("訂旅館", { day: "2026-12-23" })], "想法.md", {
      "想法.md": "見 [[2026-12-23]]\n",
    });
    const away = async () => {
      await router.navigate({ to: "/n/$", params: { _splat: "想法.md" } });
      await expect.element(list()).not.toBeInTheDocument();
    };
    await userEvent.click(
      page
        .getByRole("complementary")
        .getByRole("link", { name: /2026-12-23/ })
        .first(),
    );
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await away();
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
    await userEvent.keyboard("2026-12-23{Enter}");
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await away();
    await userEvent.click(page.getByRole("main").getByText("2026-12-23", { exact: true }), {
      modifiers: ["ControlOrMeta"],
    });
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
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
      ["遲做完", ""],
      ["今天的", ""],
      ["今天取消", "12/22 取消"],
      ["沒排就做完", ""],
      ["早做完", "12/21 完成"],
    ]);
    await expect.element(list()).toHaveAccessibleName("任務，2 個未完成");
    expect(textsOf(".daily-tasks .task-group-count")).toEqual(["2"]);
  });

  test("on another day's: those planned for or done on it, a late one on both", async () => {
    await openNote(tasks, MONDAY);
    await expect.poll(rows).toEqual([
      ["過期的", ""],
      ["遲做完", "今天完成"],
      ["早做完", ""],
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
    const editor = document.querySelector(".kushi-editor");
    clock.advance(15 * 60 * 60 * 1000);
    await expect.poll(taskTitles).toEqual(["今天的"]);
    expect(textsOf(".note-name")).toEqual(["2026-12-23"]);
    expect(document.querySelector(".kushi-editor")).toBe(editor);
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

  test("one is opened to write its description, as on the task page; a press in the note keeps it", async () => {
    const { vault, clock } = await openNote([
      storedTask("甲", { day: "2026-12-23", description: "帶護照" }),
      storedTask("乙", { day: "2026-12-23" }),
    ]);
    const description = page.getByRole("textbox", { name: "說明" });
    await userEvent.click(page.getByRole("button", { name: "甲，有說明，修改標題" }));
    await userEvent.keyboard("{Tab}{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}和機票");
    await expect.element(description).toHaveTextContent("帶護照和機票");
    await userEvent.click(page.getByText("喝咖啡。"));
    await expect.element(description).not.toBeInTheDocument();
    await userEvent.keyboard("{End}很燙");
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "甲")).toEqual([{ description: "帶護照\n和機票" }]);
    await expect
      .poll(async () => {
        const note = await vault.readNote(notePath(TODAY));
        return note._tag === "Ok" ? note.value.text : "";
      })
      .toBe("# 早上\n\n喝咖啡。很燙\n");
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
  const editor = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
  clock.advance(60_000);
  await expect.poll(() => vault.textOf(TODAY)).toBe("# 早上\n\n喝咖啡。好喝。\n");
  await userEvent.hover(list());
  await userEvent.click(boxOf("訂旅館"));
  await userEvent.click(input());
  await userEvent.keyboard("買票{Enter}");
  await expect.poll(taskTitles).toEqual(["訂旅館", "買票"]);
  expect(immersed()).toBe(false);
  expect(vault.textOf(TODAY)).toBe("# 早上\n\n喝咖啡。好喝。\n");
  // Back in the note by the keyboard, the caret is where it was.
  editor?.focus();
  await userEvent.keyboard("再來。");
  await expect.poll(editorText).toContain("喝咖啡。好喝。再來。");
  // Undo takes back what was typed there, nothing else.
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  clock.advance(60_000);
  await expect.poll(() => vault.textOf(TODAY)).toBe(TEXT);
  expect(taskTitles()).toEqual(["訂旅館", "買票"]);

  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
  const selected = getSelection()?.toString();
  expect(selected).toContain("喝咖啡");
  expect(selected).not.toContain("訂旅館");
});

test.runIf(inChromium)("Enter while composing a new one is the IME's", async () => {
  await openNote();
  await userEvent.click(input());
  await cdp().send("Input.imeSetComposition", {
    text: "ㄌㄩˇ",
    selectionStart: 3,
    selectionEnd: 3,
  });
  await cdp().send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "Process",
    code: "Enter",
    windowsVirtualKeyCode: 229,
    nativeVirtualKeyCode: 229,
  });
  await cdp().send("Input.insertText", { text: "旅" });
  await expect.element(input()).toHaveValue("旅");
  expect(taskTitles()).toEqual([]);
  await userEvent.keyboard("{Enter}");
  await expect.poll(taskTitles).toEqual(["旅"]);
});

describe("a tasks file that cannot be changed", () => {
  test("a newer Kushi's says so, its tasks only to be looked at", async () => {
    const tasks = [storedTask("訂旅館", { day: "2026-12-23" })];
    const text = tasksFileText(tasks, { version: 2 });
    const { vault } = await openNote([], TODAY, { [TASKS]: text });
    await expect.element(list().getByRole("alert")).toMatchTextContent(/較新版本的 Kushi/);
    await expect.element(input()).not.toBeInTheDocument();
    expect(taskTitles()).toEqual(["訂旅館"]);
    expect(vault.textOf(TASKS)).toBe(text);
  });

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
  "on a phone, all there is to tap is 44px, and the title opens its page",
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
    await userEvent.click(page.getByRole("button", { name: "今天，「今天的」的日期" }));
    await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "明天" }));
    await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
    await expect.poll(taskTitles).toEqual(["過期的"]);
    await userEvent.click(input());
    await userEvent.keyboard("買票{Enter}");
    await expect.poll(taskTitles).toEqual(["過期的", "買票"]);
  },
);
