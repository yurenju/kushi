// The day a task was done or cancelled on (完成日期) in the phone layout: said under its title, changed on its page.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  finishedTasks,
  openAppOn,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const ended = (title: string, planned: string, day: number, status = "done"): StoredTask => {
  const made = storedTask(title, { day: planned });
  const at = new Date(2026, 11, day, 8).toISOString();
  return { ...made, changes: [...made.changes, { id: `${made.id}-e`, at, set: { status } }] };
};
const open = (tasks: readonly StoredTask[], path = "/tasks") =>
  openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText(tasks),
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
      "日記/2026-12-23.md": "今天的事\n",
    }),
    path,
  );
const sheet = () => page.getByRole("dialog");
const days = (name: string) => sheet().getByRole("group", { name });
const pressed = () => textsOf("dialog[open] .day-chip[aria-pressed=true]");
const openTask = async (title: string) => {
  await userEvent.click(page.getByRole("button", { name: title, exact: false }).last());
  await expect.element(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: /的(完成|取消)日期$/ }));
  await expect.element(sheet()).toBeVisible();
};
const goBack = () => userEvent.click(page.getByRole("button", { name: "返回", exact: true }));

test("a daily note's list says it of a task finished on another day, and its page changes it", async () => {
  const { vault, clock } = await open(
    [ended("訂車票", "2026-12-20", 23), ended("整理箱子", "2026-12-23", 22)],
    `/n/${encodeURIComponent("日記")}/2026-12-23.md`,
  );
  await expect.poll(taskTitles).toEqual(["訂車票", "整理箱子"]);
  expect(textsOf(".task-row .task-date")).toEqual(["12/22 完成"]);

  await openTask("訂車票");
  await expect.element(days("完成日期")).toBeVisible();
  expect(textsOf("dialog[open] .day-chip")).toEqual(["今天", "昨天", "排定那天 12/20", "選日期…"]);
  expect(pressed()).toEqual(["今天"]);
  expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
  await userEvent.click(days("完成日期").getByRole("button", { name: "昨天" }));
  await expect.element(sheet()).not.toBeInTheDocument();
  await expect.element(page.getByText("昨天完成").or(page.getByText("12/22 完成"))).toBeVisible();
  await goBack();
  await expect.poll(taskTitles).toEqual(["整理箱子"]);
  clock.advance(1000);
  await expect.poll(() => changesOf(vault, "訂車票")?.at(-1)).toEqual({ finishedOn: "2026-12-22" });
});

test("a day that no button is of is beside the name, and any up to today can be chosen", async () => {
  vi.spyOn(HTMLInputElement.prototype, "showPicker").mockReturnValue();
  await open([ended("買票", "2026-12-23", 21, "cancelled")]);
  await userEvent.click(page.getByRole("button", { name: "已完成" }));
  expect(finishedTasks()).toEqual([["買票", "12/21 取消"]]);
  await openTask("買票");
  await expect.element(days("取消日期")).toBeVisible();
  expect(textsOf(".finish-days-name")).toEqual(["取消日期12/21"]);
  expect(pressed()).toEqual([]);
  await userEvent.click(days("取消日期").getByRole("button", { name: "選日期…" }));
  const field = sheet().getByLabelText("取消日期", { exact: true }).last();
  await userEvent.fill(field, "2026-12-24");
  await userEvent.click(sheet().getByRole("button", { name: "改成這天" }));
  await expect.element(sheet()).toBeVisible();
  await userEvent.fill(field, "2026-12-01");
  await expect.element(page.getByText("12/1 取消")).toBeVisible();
  await goBack();
  await expect.poll(finishedTasks).toEqual([["買票", "12/1 取消"]]);
});
