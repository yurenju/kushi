// The day a task was done or cancelled on (完成日期), said and changed in its row.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mouse } from "../editor/view/testing.ts";
import { showOnComputer, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  finishedTasks,
  openAppOn,
  storedTask,
  type StoredTask,
  taskGroups,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

afterEach(async () => {
  unmountApps();
  vi.restoreAllMocks();
  await showOnComputer();
});

const TASKS = ".kushi/tasks.json";
const SETTINGS = JSON.stringify({
  version: 1,
  changedAt: "2026-12-20T09:00:00.000Z",
  dailyNotes: { folder: "日記" },
});
const note = (day: string) => `/n/${encodeURIComponent("日記")}/${day}.md`;

/** A task given `status` at 08:00 on `day` of December, and what else is said then. */
const ended = (
  title: string,
  planned: string | undefined,
  day: number,
  set: Readonly<Record<string, string>> = { status: "done" },
): StoredTask => {
  const made = storedTask(title, planned === undefined ? {} : { day: planned });
  const change = { id: `${made.id}-e`, at: new Date(2026, 11, day, 8).toISOString(), set };
  return { ...made, changes: [...made.changes, change] };
};

const open = async (tasks: readonly StoredTask[], path = "/tasks", version = 1) => {
  // Where another test left it, it could be over a row.
  await mouse.move(0, 0);
  return openAppOn(
    vaultOf({
      [TASKS]: JSON.stringify({ ...JSON.parse(tasksFileText(tasks)), version }),
      ".kushi/settings.json": SETTINGS,
      "日記/2026-12-23.md": "今天的事\n",
      "日記/2026-12-22.md": "昨天的事\n",
    }),
    path,
  );
};

const rowOf = (title: string) => page.getByRole("listitem").filter({ hasText: title });
const dateOf = (title: string) =>
  page.getByRole("button", { name: new RegExp(`，改「${title}」的(完成|取消)日期$`) });
const item = (name: string) => page.getByRole("menuitem", { name, exact: false });
const openFinished = () => userEvent.click(page.getByRole("button", { name: "已完成" }));
const choose = async (title: string, name: string) => {
  await userEvent.hover(rowOf(title));
  await userEvent.click(dateOf(title));
  await userEvent.click(item(name));
};
const field = (name = "完成日期") => page.getByLabelText(name, { exact: true });

describe("in 已完成", () => {
  test("opens a menu of the days most used, each with its date", async () => {
    await open([
      ended("剪頭髮", "2026-12-20", 23),
      ended("買票", "2026-12-22", 23),
      ended("想旅行", undefined, 23),
    ]);
    await openFinished();
    const usual = ["今天 12/23", "昨天 12/22"];
    for (const [title, days] of [
      ["剪頭髮", [...usual, "排定那天 12/20"]],
      ["買票", usual],
      ["想旅行", usual],
    ] as const) {
      await userEvent.click(dateOf(title));
      await expect.element(item("選日期…")).toBeVisible();
      expect(textsOf(".day-menu [role=menuitem]")).toEqual([...days, "選日期…"]);
      await userEvent.keyboard("{Escape}");
      await expect.element(dateOf(title)).toHaveFocus();
    }
  });

  test("another day puts a task in its place at once, a cancelled one too, the focus with it", async () => {
    const { vault, clock } = await open([
      ended("剪頭髮", "2026-12-20", 23),
      ended("買票", undefined, 22, { status: "cancelled" }),
      ended("回信", undefined, 21),
    ]);
    await openFinished();
    expect(finishedTasks()).toEqual([
      ["剪頭髮", "今天完成"],
      ["買票", "12/22 取消"],
      ["回信", "12/21 完成"],
    ]);
    await choose("剪頭髮", "排定那天");
    await expect.element(dateOf("剪頭髮")).toHaveFocus();
    await choose("買票", "今天");
    expect(finishedTasks()).toEqual([
      ["買票", "今天取消"],
      ["回信", "12/21 完成"],
      ["剪頭髮", "12/20 完成"],
    ]);
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "剪頭髮"))
      .toEqual([{ status: "done" }, { finishedOn: "2026-12-20" }]);
  });

  test("選日期… takes any day up to today, and none after", async () => {
    vi.spyOn(HTMLInputElement.prototype, "showPicker").mockReturnValue();
    await open([ended("買票", undefined, 22, { status: "cancelled" })]);
    await openFinished();
    await choose("買票", "選日期…");
    await expect.element(field("取消日期")).toHaveFocus();
    await expect.element(field("取消日期")).toHaveValue("2026-12-22");
    await userEvent.fill(field("取消日期"), "2026-12-24");
    await userEvent.click(page.getByRole("button", { name: "改成這天" }));
    await expect.element(field("取消日期")).toBeVisible();
    expect(finishedTasks()).toEqual([["買票", "12/22 取消"]]);
    // Long before it was made, too.
    await userEvent.fill(field("取消日期"), "2026-11-02");
    await expect.poll(finishedTasks).toEqual([["買票", "11/2 取消"]]);
  });

  test("open again and then done, a task is done today", async () => {
    const { vault, clock } = await open([
      ended("剪頭髮", undefined, 22, { status: "done", finishedOn: "2026-12-20" }),
    ]);
    await openFinished();
    expect(finishedTasks()).toEqual([["剪頭髮", "12/20 完成"]]);
    await userEvent.click(page.getByRole("checkbox", { name: "剪頭髮" }));
    await userEvent.click(page.getByRole("checkbox", { name: "剪頭髮" }));
    await expect.element(dateOf("剪頭髮")).toHaveTextContent("今天完成");
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "剪頭髮")?.at(-1)).toEqual({ status: "done" });
  });

  test("while tasks cannot be changed it is only text", async () => {
    await open([ended("剪頭髮", undefined, 22)], "/tasks", 2);
    await openFinished();
    expect(finishedTasks()).toEqual([["剪頭髮", "12/22 完成"]]);
    await expect.element(dateOf("剪頭髮")).not.toBeInTheDocument();
  });
});

test("one just finished stays where it is when its day is changed", async () => {
  await open([
    storedTask("打包", { day: "2026-12-23" }),
    storedTask("買票", { day: "2026-12-23" }),
  ]);
  await userEvent.click(page.getByRole("checkbox", { name: "打包" }));
  await choose("打包", "昨天");
  expect(taskGroups()).toEqual([
    [
      "今天",
      "1",
      [
        ["打包", "12/22 完成"],
        ["買票", "今天"],
      ],
    ],
  ]);
});

describe("in the list of a day", () => {
  const opacityOf = (title: string) => getComputedStyle(dateOf(title).element()).opacity;

  test("done on that day, it is said only where the row is pointed at", async () => {
    await open(
      [ended("訂車票", "2026-12-21", 23), ended("整理箱子", "2026-12-23", 22)],
      note("2026-12-23"),
    );
    await expect.poll(taskTitles).toEqual(["訂車票", "整理箱子"]);
    expect([opacityOf("訂車票"), opacityOf("整理箱子")]).toEqual(["0", "1"]);
    await expect.element(dateOf("整理箱子")).toHaveTextContent("12/22 完成");
    await userEvent.hover(rowOf("訂車票"));
    expect(opacityOf("訂車票")).toBe("1");
    await expect.element(dateOf("訂車票")).toHaveTextContent("今天完成");
  });

  test("done yesterday after all, a task goes from today's to yesterday's, the focus to the next", async () => {
    const { router } = await open(
      [storedTask("訂車票", { day: "2026-12-21" }), storedTask("打包", { day: "2026-12-23" })],
      note("2026-12-23"),
    );
    await userEvent.click(page.getByRole("checkbox", { name: "訂車票" }));
    await choose("訂車票", "昨天");
    await expect.poll(taskTitles).toEqual(["打包"]);
    await expect.element(page.getByRole("checkbox", { name: "打包" })).toHaveFocus();
    await router.navigate({ to: "/n/$", params: { _splat: "日記/2026-12-22.md" } });
    await expect.poll(taskTitles).toEqual(["訂車票"]);
  });

  test("done and then cancelled, it leaves the day it was done once given the day it was cancelled", async () => {
    const done = ended("寄包裹", undefined, 23);
    const at = new Date(2026, 11, 23, 8, 30).toISOString();
    const cancelled = { id: `${done.id}-c`, at, set: { status: "cancelled" } };
    await open(
      [
        { ...done, changes: [...done.changes, cancelled] },
        storedTask("打包", { day: "2026-12-23" }),
      ],
      note("2026-12-23"),
    );
    await expect.poll(taskTitles).toEqual(["寄包裹", "打包"]);
    await choose("寄包裹", "昨天");
    await expect.poll(taskTitles).toEqual(["打包"]);
  });

  test("in 一週, one planned for no day moves to the day it was done", async () => {
    // The days one under the other: in columns there is no room for dates.
    await page.viewport(960, 800);
    await open([ended("寄包裹", undefined, 23)], "/week/2026-12-23");
    const on = (day: string) => page.getByRole("region", { name: new RegExp(day) });
    await expect.element(on("週三 12/23").getByText("寄包裹")).toBeVisible();
    await choose("寄包裹", "昨天");
    await expect.element(on("週二 12/22").getByText("寄包裹")).toBeVisible();
    await expect.element(on("週三 12/23").getByText("寄包裹")).not.toBeInTheDocument();
  });
});
