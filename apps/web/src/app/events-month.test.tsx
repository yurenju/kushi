// The events (行程) of a linked Google Calendar in a month: on the days of a
// wide one, and as dots, with a list under them, in a narrow one and on a phone.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  CLUB,
  forgetDevices,
  linked,
  rowsIn,
  serverWith,
  timed,
  visit,
  wholeDays,
} from "./events/testing.ts";
import { storedTask } from "./tasks/testing.ts";
import { showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

afterEach(async () => {
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const MONTH = "/month/2026-12";
const tasks = () => [
  ...["打包", "訂位", "繳費"].map((title) => storedTask(title, { day: "2026-12-23" })),
  storedTask("還書", { day: "2026-12-25" }),
];
const events = () => [
  timed("晚餐", [23, "19:00"], [23, "20:30"]),
  wholeDays("旅行", "2026-12-22", "2026-12-24", { calendar: CLUB.id }),
  timed("看牙醫", [23, "10:30"], [23, "11:15"]),
];
const link = (name: string) => page.getByRole("link", { name, exact: true });
const inDay = (name: string) => rowsIn(link(name).element().closest(".month-day"));
const FULL = "2026 年 12 月 23 日 週三，3 個行程，3 個任務";

test("a day has its events before its tasks, all of them counted in how many more there are", async () => {
  await page.viewport(1280, 760);
  const server = serverWith(tasks());
  server.giveEvents(() => linked(events()));
  await visit(server, MONTH);
  await expect.element(link(FULL)).toBeVisible();
  expect(server.eventsAsked()).toEqual(["2026-11-29 2027-01-02"]);
  const shown = inDay(FULL);
  const all = ["整天 旅行", "10:30 看牙醫", "19:00 晚餐", "打包", "訂位", "繳費"];
  expect(shown.length).toBeLessThan(all.length);
  expect(shown).toEqual(all.slice(0, shown.length));
  await expect
    .element(page.getByRole("link", { name: `還有 ${all.length - shown.length} 個` }))
    .toBeVisible();
  expect(inDay("2026 年 12 月 22 日 週二，1 個行程")).toEqual(["整天 旅行"]);
  expect(inDay("2026 年 12 月 25 日 週五，1 個任務")).toEqual(["還書"]);
  // With room for all, there is nothing more.
  await page.viewport(1280, 1400);
  await expect.poll(() => inDay(FULL)).toEqual(all);
});

test.each([
  ["a narrow pane", () => page.viewport(860, 800)],
  ["a phone", () => showOnPhone()],
])(
  "in %s a day has dots, and the one chosen its events and tasks under the month",
  async (_, show) => {
    await show();
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    await visit(server, MONTH);
    const day = (name: string) => page.getByRole("button", { name, exact: true });
    await expect.element(day(FULL)).toBeVisible();
    const dots = (name: string) =>
      Array.from(
        day(name).element().querySelectorAll(".month-day-dot"),
        (dot) => getComputedStyle(dot).backgroundColor,
      );
    // One for each calendar, in its colour, and one for the tasks.
    expect(new Set(dots(FULL)).size).toBe(3);
    expect(dots(FULL)).toHaveLength(3);
    expect(dots("2026 年 12 月 22 日 週二，1 個行程")).toEqual([dots(FULL)[0]]);
    expect(dots("2026 年 12 月 25 日 週五，1 個任務")).toEqual([dots(FULL)[2]]);
    const under = () => rowsIn(document.querySelector(".week-day"));
    expect(under()).toEqual(["整天 旅行", "10:30 看牙醫", "19:00 晚餐", "打包", "訂位", "繳費"]);
    await userEvent.click(day("2026 年 12 月 22 日 週二，1 個行程"));
    await expect.poll(under).toEqual(["整天 旅行"]);
  },
);
