// 一週 in a pane wide enough: its seven days beside one another.
import { afterEach, beforeEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { showOnComputer, unmountApps } from "./testing.tsx";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";

const TASKS = ".kushi/tasks.json";
const LONG = "Averyveryveryveryverylongwordwithoutanyspaceinit and a few more after it";

beforeEach(() => showOnComputer());
afterEach(async () => {
  unmountApps();
  await showOnComputer();
});

const open = () => {
  const trip = storedTask("去旅行", { day: "2026-12-26" });
  return openAppOn(
    vaultOf({
      [TASKS]: tasksFileText([
        trip,
        storedTask("還書", { day: "2026-12-21" }),
        storedTask("訂旅館 #旅行", { day: "2026-12-24", parent: trip.id, description: "兩晚" }),
        storedTask(LONG, { day: "2026-12-23" }),
      ]),
    }),
    "/week/2026-12-23",
  );
};
const days = () => Array.from(document.querySelectorAll<HTMLElement>(".week-day"));
const dayAt = (index: number) => days()[index] ?? panic(`no day ${index}`);
/** How many of the days are beside one another. */
const columns = () => new Set(days().map((day) => day.getBoundingClientRect().left)).size;
const shows = (selector: string) =>
  Array.from(document.querySelectorAll(selector)).some((part) => part.checkVisibility());

test("a task is its box and its title, on as many lines as it takes, in a column no wider for it", async () => {
  await open();
  await expect.poll(columns).toBe(7);
  const widths = days().map((day) => day.getBoundingClientRect().width);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(2);
  const title =
    dayAt(3).querySelector<HTMLElement>(".task-title") ?? panic("no title on Wednesday");
  expect(title.textContent).toBe(LONG);
  expect(title.getBoundingClientRect().height).toBeGreaterThan(50);
  expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
  expect(shows(".week-day :is(.task-tags, .task-parents, .task-description-mark)")).toBe(false);
  expect(shows(".week-day :is(.task-date, .task-more)")).toBe(false);
  // What the colour says, for who does not see it.
  await expect.element(page.getByRole("button", { name: "還書，過期" })).toBeVisible();
  await expect.element(page.getByRole("region", { name: "週三 12/23 今天" })).toBeVisible();
});

test("as the pane gets narrow they go under one another, and back, what is half typed still there", async () => {
  await open();
  await expect.poll(columns).toBe(7);
  const box = page.elementLocator(dayAt(5)).getByRole("textbox", { name: "新增任務" });
  await userEvent.click(box);
  await userEvent.keyboard("包禮");
  await page.viewport(1000, 800);
  await expect.poll(columns).toBe(1);
  await expect.element(box).toHaveValue("包禮");
  await expect.element(box).toHaveFocus();
  // Room again without the sidebar.
  await userEvent.click(page.getByRole("button", { name: "側欄" }));
  await expect.poll(columns).toBe(7);
  await expect.element(box).toHaveValue("包禮");
});

test.each(["en", "ja", "zh-Hant"] as const)("in %s all of it has room", async (language) => {
  await showIn(language);
  // The narrowest pane with columns.
  await page.viewport(1096, 800);
  await open();
  await expect.poll(columns).toBe(7);
  const parts = document.querySelectorAll<HTMLElement>(
    ".week-range, .week-now, .week-day-weekday, .week-day-number, .day-views button",
  );
  for (const part of parts) expect(part.scrollWidth).toBeLessThanOrEqual(part.clientWidth + 1);
  const main = document.querySelector(".pane") ?? panic("no pane");
  expect(main.scrollWidth).toBe(main.clientWidth);
});
