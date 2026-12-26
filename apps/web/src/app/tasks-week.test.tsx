import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { clickBeside, panes } from "./panes-testing.ts";
import { addressOf, comeBack, openCommandPalette, unmountApps } from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { SETTINGS, settings } from "./today-testing.ts";

const TASKS = ".kushi/tasks.json";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

/** Opens `path` on Wednesday 23 December 2026. */
const openApp = (
  tasks: readonly StoredTask[] | string,
  path = "/tasks?view=week",
  files: Readonly<Record<string, string>> = {},
) =>
  openAppOn(
    vaultOf({ [TASKS]: typeof tasks === "string" ? tasks : tasksFileText(tasks), ...files }),
    path,
  );

/** Each day on screen: its heading, and its rows' titles, each with what it says of its day where that shows. */
const week = (root: ParentNode = document) =>
  Array.from(root.querySelectorAll(".week-day"), (day) => [
    day.querySelector(".week-day-name")?.textContent,
    ...Array.from(day.querySelectorAll(".task-row"), (row) => {
      const date = row.querySelector(".task-date:not(.task-date-known)");
      return [row.querySelector(".task-title")?.textContent, date?.textContent]
        .filter((text) => text !== undefined)
        .join(" ");
    }),
  ]);
const EMPTY = ["週日 12/20", "週一 12/21", "週二 12/22", "週三 12/23今天", "週四 12/24"]
  .concat("週五 12/25", "週六 12/26")
  .map((name) => [name]);
const weekWith = (tasks: Readonly<Record<string, readonly string[]>>) =>
  EMPTY.map(([name = ""]) => [name, ...(tasks[name.slice(0, 2)] ?? [])]);

const plan = () => [
  storedTask("還書", { day: "2026-12-21" }),
  storedTask("買票", { day: "2026-12-23", status: "done" }),
  storedTask("打包", { day: "2026-12-23" }),
  storedTask("剪頭髮", { day: "2026-12-26" }),
  storedTask("想旅行去哪"),
  storedTask("大掃除", { day: "2026-12-27" }),
];
const dayOf = (name: string) => page.getByRole("region", { name });
const choice = (name: string) =>
  page.getByRole("group", { name: "顯示方式" }).getByRole("button", { name });
const range = () => document.querySelector(".week-range")?.textContent;
const PLANNED = weekWith({
  週一: ["還書 過期"],
  // Done on the day it was made.
  週三: ["買票 12/20 完成", "打包"],
  週六: ["剪頭髮"],
});

describe("一週", () => {
  test("has seven days from Sunday, each with its own tasks, done and overdue ones where they were", async () => {
    await openApp(plan());
    await expect.poll(() => week()).toEqual(PLANNED);
    expect(range()).toBe("12/20 – 12/26");
    expect(
      Array.from(
        document.querySelectorAll<HTMLElement>(".week-day"),
        ({ dataset }) => dataset["when"],
      ),
    ).toEqual(["past", "past", "past", "today", undefined, undefined, undefined]);
  });

  test("goes to the week before, the week after, and back to this one", async () => {
    await openApp(plan());
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    expect(range()).toBe("12/27 – 1/2");
    await expect.poll(taskTitles).toEqual(["大掃除"]);
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    expect(range()).toBe("1/3 – 1/9");
    await userEvent.click(page.getByRole("button", { name: "這一週" }));
    expect(range()).toBe("12/20 – 12/26");
    await userEvent.click(page.getByRole("button", { name: "上一週" }));
    expect(range()).toBe("12/13 – 12/19");
  });

  test("one with no day that is done is on that day; one put on another day goes there", async () => {
    const { vault, clock } = await openApp([
      storedTask("打包", { day: "2026-12-23" }),
      {
        ...storedTask("洗碗"),
        changes: [
          {
            id: "a",
            at: "2026-12-20T01:00:00.000Z",
            set: { title: "洗碗", status: "open", day: null },
          },
          { id: "b", at: new Date(2026, 11, 22, 9).toISOString(), set: { status: "done" } },
        ],
      },
    ]);
    await expect.poll(() => week()).toEqual(weekWith({ 週二: ["洗碗"], 週三: ["打包"] }));
    const row = page.getByRole("listitem").filter({ hasText: "打包" });
    await userEvent.hover(row);
    await userEvent.click(row.getByRole("button", { name: "今天，「打包」的日期" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/u }));
    await expect.poll(() => week()).toEqual(weekWith({ 週二: ["洗碗"], 週四: ["打包"] }));
    clock.advance(1000);
    await expect.poll(() => storedFile(vault).tasks[0]?.day).toBe("2026-12-24");
  });

  test("the last row of a day adds to it, and keeps what is half typed while another week is shown", async () => {
    const { vault, clock } = await openApp([]);
    const box = () => dayOf("週五 12/25").getByRole("textbox", { name: "新增任務" });
    await userEvent.click(box());
    await userEvent.keyboard("寄卡片{Enter}包禮");
    await expect.poll(() => week()).toEqual(weekWith({ 週五: ["寄卡片"] }));
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    await userEvent.click(page.getByRole("button", { name: "這一週" }));
    await expect.element(box()).toHaveValue("包禮");
    clock.advance(1000);
    await expect
      .poll(() => storedFile(vault).tasks.map(({ title, day }) => [title, day]))
      .toEqual([["寄卡片", "2026-12-25"]]);
  });

  test("a day's name opens its daily note, or the day while it has none", async () => {
    const { router } = await openApp([], undefined, {
      [SETTINGS]: settings({ folder: "日記" }),
      "日記/2026-12-21.md": "下雨\n",
    });
    const link = (name: string) => page.getByRole("link", { name, exact: true });
    await expect.poll(() => link("週一 12/21").element().getAttribute("href")).toContain("/n/");
    await userEvent.click(link("週一 12/21"));
    await expect.poll(() => addressOf(router)).toBe("/n/日記/2026-12-21.md");
    router.history.back();
    await userEvent.click(link("週四 12/24"));
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-24");
  });

  test("a subtask says where it belongs, and a click there opens that in the list", async () => {
    const trip = storedTask("去旅行");
    await openApp([trip, storedTask("訂房", { parent: trip.id, day: "2026-12-24" })]);
    await userEvent.click(page.getByRole("button", { name: "屬於「去旅行」，打開" }));
    await expect.element(choice("清單")).toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveValue("去旅行");
  });

  test("past midnight, what is today and overdue moves on; the week stays", async () => {
    const { clock } = await openAppOn(
      vaultOf({ [TASKS]: tasksFileText([storedTask("打包", { day: "2026-12-26" })]) }),
      "/tasks?view=week",
      new Date(2026, 11, 26, 23, 59),
    );
    await expect.poll(() => week().at(-1)).toEqual(["週六 12/26今天", "打包"]);
    clock.advance(120_000);
    await expect.poll(() => week().at(-1)).toEqual(["週六 12/26", "打包 過期"]);
    expect(range()).toBe("12/20 – 12/26");
    await userEvent.click(page.getByRole("button", { name: "這一週" }));
    expect(range()).toBe("12/27 – 1/2");
  });

  test("while the tasks cannot be changed they are only shown, and it says why", async () => {
    await openApp(JSON.stringify({ version: 2, tasks: plan() }));
    await expect.poll(() => week()).toEqual(PLANNED);
    await expect.element(page.getByRole("main").getByRole("alert")).toMatchTextContent(/較新版本/);
    expect(page.getByRole("textbox", { name: "新增任務" }).query()).toBeNull();
    expect(page.getByRole("checkbox").query()).toBeNull();
  });
});

describe("清單 and 一週", () => {
  test("are chosen beside the name of the page, which opens in the last one chosen here", async () => {
    const { router } = await openApp(plan(), "/tasks");
    await expect.element(choice("清單")).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(choice("一週"));
    await expect.poll(() => week()).toEqual(PLANNED);
    await expect.element(choice("一週")).toHaveFocus();
    // The way back is to what was there before the page.
    expect(router.state.location.search).toEqual({ view: "week" });
    await expect
      .element(page.getByRole("link", { name: "任務", exact: true }))
      .toHaveAttribute("aria-current", "page");
    // Pressed where it is already, it stays as it is.
    await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
    expect(router.state.location.search).toEqual({ view: "week" });

    await userEvent.click(document.querySelector(".note-list-row") ?? panic("no note"));
    await expect.poll(() => document.querySelector(".week-day")).toBeNull();
    await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => week()).toEqual(PLANNED);
    await userEvent.click(choice("清單"));
    await expect.element(page.getByRole("region", { name: /^之後/u })).toBeVisible();
  });

  test("each has what was typed in it, and the week gone to, on coming back from the other", async () => {
    await openApp(plan(), "/tasks?view=list");
    const newTask = () => page.getByRole("textbox", { name: "新增任務", exact: true });
    await userEvent.click(newTask());
    await userEvent.keyboard("買燈泡");
    await userEvent.click(choice("一週"));
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    await userEvent.click(newTask().first());
    await userEvent.keyboard("掃地");
    await userEvent.click(choice("清單"));
    await expect.element(newTask()).toHaveValue("買燈泡");
    await userEvent.click(choice("一週"));
    expect(range()).toBe("12/27 – 1/2");
    await expect.element(newTask().first()).toHaveValue("掃地");
  });

  test("the command palette opens 一週, and the page opens in it from then on", async () => {
    await openApp(plan(), "/");
    await openCommandPalette();
    await userEvent.keyboard("一週{Enter}");
    await expect.poll(() => week()).toEqual(PLANNED);
    await userEvent.click(document.querySelector(".note-list-row") ?? panic("no note"));
    await expect.poll(() => document.querySelector(".week-day")).toBeNull();
    await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => week()).toEqual(PLANNED);
  });

  test("side by side, what is done in one is there in the other at once, and each stays as it is", async () => {
    await openApp(plan(), "/tasks");
    await expect.poll(taskTitles).not.toEqual([]);
    await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => panes().length).toBe(2);
    const left = panes()[0] ?? panic("no pane");
    const right = panes()[1] ?? panic("no second pane");
    const [list, days] = [page.elementLocator(left), page.elementLocator(right)];
    await userEvent.click(days.getByRole("button", { name: "一週" }));
    await expect.poll(() => week(right)).toEqual(PLANNED);
    expect(left.querySelector(".week-day")).toBeNull();

    await userEvent.click(list.getByRole("button", { name: "排日期，「想旅行去哪」的日期" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/u }));
    await expect
      .poll(() => week(right).find(([name]) => name?.startsWith("週四")))
      .toEqual(["週四 12/24", "想旅行去哪"]);
    await userEvent.click(list.getByRole("checkbox", { name: "打包" }));
    await expect.element(days.getByRole("checkbox", { name: "打包" })).toBeChecked();
    await userEvent.click(days.getByRole("checkbox", { name: "剪頭髮" }));
    await expect.element(list.getByRole("checkbox", { name: "剪頭髮" })).toBeChecked();
    comeBack();
    expect(left.querySelector(".week-day")).toBeNull();
  });
});
