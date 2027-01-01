// The events (行程) of a linked Google Calendar in a day and a week, and what
// becomes of them offline and as the link goes. The month: events-month.test.tsx.
import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { err } from "@kushi/core/lib/result/index.ts";
import { createEventsSource, eventsDatabaseOf } from "../adapters/events-source.ts";
import {
  CLUB,
  forgetDevices,
  linked,
  MINE,
  newDevice,
  rowsIn,
  serverWith,
  timed,
  visit,
  wholeDays,
} from "./events/testing.ts";
import { storedTask } from "./tasks/testing.ts";
import { comeBack, showOnComputer, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import { SETTINGS, settings } from "./today-testing.ts";

afterEach(async () => {
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const DAY = "/day/2026-12-23";
const WEEK = "/week/2026-12-23";

const events = () => [
  timed("晚餐", [23, "19:00"], [23, "20:30"]),
  timed("看牙醫", [23, "10:30"], [23, "11:15"]),
  wholeDays("爸媽出門旅行", "2026-12-22", "2026-12-24", { calendar: CLUB.id }),
  timed("夜車", [24, "22:00"], [25, "06:00"]),
  timed("跨年前的聚會", [21, "20:00"], [22, "00:00"]),
];
const tasks = () => [
  storedTask("打包", { day: "2026-12-23" }),
  storedTask("還書", { day: "2026-12-25" }),
];

const day = () => rowsIn(document.querySelector(".daily-tasks"));
/** The rows of each day of the week, by its day of the month. */
const week = (): Readonly<Record<string, readonly string[]>> =>
  Object.fromEntries(
    Array.from(document.querySelectorAll(".week-day"), (each) => [
      each.querySelector(".week-day-number")?.textContent ?? "",
      rowsIn(each),
    ]),
  );
const strip = () => page.getByRole("status").filter({ hasText: "Google" });
const groups = () => textsOf(".daily-tasks .task-group-name");

const IN_WEEK = {
  20: [],
  21: ["20:00 跨年前的聚會"],
  22: ["整天 爸媽出門旅行"],
  23: ["整天 爸媽出門旅行", "10:30 看牙醫", "19:00 晚餐", "打包"],
  24: ["整天 爸媽出門旅行", "22:00 夜車"],
  // On its second day it says no time.
  25: ["夜車", "還書"],
  26: [],
};

describe("一天", () => {
  test("has the events of the day over its tasks, whole days first, then by when they start", async () => {
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    await visit(server, DAY);
    await expect.poll(day).toEqual(["整天 爸媽出門旅行", "10:30 看牙醫", "19:00 晚餐", "打包"]);
    expect(groups()).toEqual(["行程", "任務"]);
    // The whole week of it, so that turning to another day of it shows at once.
    expect(server.eventsAsked()).toEqual(["2026-12-20 2026-12-26"]);
  });

  test("has asked for its week from Monday where weeks start then", async () => {
    const file = settings({ folder: "日記" }, { weekStartsOn: "monday" });
    const server = serverWith(tasks(), { [SETTINGS]: file });
    server.giveEvents(() => linked(events()));
    await visit(server, "/day/2026-12-27");
    await expect.poll(() => server.eventsAsked().at(-1)).toBe("2026-12-21 2026-12-27");
  });

  test("a day with a daily note has them too, and one without events has no such group", async () => {
    const server = serverWith(tasks(), { "日記/2026-12-23.md": "今天的\n" });
    server.giveEvents(() => linked([timed("晚餐", [23, "19:00"], [23, "20:30"])]));
    await visit(server, "/n/日記/2026-12-23.md");
    await expect.poll(day).toEqual(["19:00 晚餐", "打包"]);
    unmountApps();
    await visit(server, "/day/2026-12-25");
    await expect.poll(day).toEqual(["還書"]);
    await expect.poll(() => server.eventsAsked().length).toBe(2);
    expect(groups()).toEqual(["任務"]);
  });

  test("an event with no title says so, and one of which only that is known says busy", async () => {
    const server = serverWith();
    const { title: _, ...untitled } = timed("甲", [23, "09:00"], [23, "10:00"]);
    const { title: __, ...busy } = timed("乙", [23, "11:00"], [23, "12:00"], { busy: true });
    server.giveEvents(() => linked([untitled, busy]));
    await visit(server, DAY);
    await expect.poll(day).toEqual(["09:00 （沒有標題）", "11:00 忙碌"]);
  });
});

describe("一週", () => {
  test.each([
    ["seven columns", 1400],
    ["days under one another", 960],
  ])("in %s each day has its events over its tasks", async (_, width) => {
    await page.viewport(width, 800);
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    await visit(server, WEEK);
    await expect.poll(week).toEqual(IN_WEEK);
    // On a ground in the colour of its calendar.
    const grounds = ["晚餐", "爸媽出門旅行"].map((title) => {
      const row = [...document.querySelectorAll(".event-row")].find((each) =>
        each.textContent.includes(title),
      );
      return row === undefined ? "" : getComputedStyle(row).backgroundColor;
    });
    expect(new Set([...grounds, "", "rgba(0, 0, 0, 0)"]).size).toBe(4);
  });

  test("on a phone too", async () => {
    await showOnPhone();
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    await visit(server, WEEK);
    await expect.poll(week).toEqual(IN_WEEK);
  });
});

describe("as last read", () => {
  test("they show before the server answers, then what it says, and again on coming back", async () => {
    const server = serverWith();
    server.giveEvents(() => linked([timed("晚餐", [23, "19:00"], [23, "20:30"])]));
    const { device } = await visit(server, DAY);
    await expect.poll(day).toEqual(["19:00 晚餐"]);
    unmountApps();

    server.giveEvents(() => "failed");
    await visit(server, DAY, { device });
    await expect.poll(day).toEqual(["19:00 晚餐"]);
    await expect.poll(() => server.eventsAsked().length).toBe(2);
    expect(strip().elements()).toEqual([]);

    server.giveEvents(() => linked([timed("宵夜", [23, "22:00"], [23, "23:00"])]));
    comeBack();
    await expect.poll(day).toEqual(["22:00 宵夜"]);
  });

  test("they show offline, with nothing said of it", async () => {
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    const { device } = await visit(server, WEEK);
    await expect.poll(week).toEqual(IN_WEEK);
    unmountApps();
    server.setOffline(true);
    await visit(server, DAY, { device });
    await expect.poll(day).toEqual(["整天 爸媽出門旅行", "10:30 看牙醫", "19:00 晚餐", "打包"]);
    expect(strip().elements()).toEqual([]);
  });

  test("those of a calendar no longer chosen go, and all of them once nothing is linked", async () => {
    const server = serverWith();
    const dinner = timed("晚餐", [23, "19:00"], [23, "20:30"]);
    const trip = wholeDays("爸媽出門旅行", "2026-12-22", "2026-12-24", { calendar: CLUB.id });
    server.giveEvents(() => linked([dinner, trip]));
    const device = newDevice();
    await visit(server, DAY, { device });
    await expect.poll(day).toEqual(["整天 爸媽出門旅行", "19:00 晚餐"]);
    server.giveEvents(() => linked([dinner], [MINE]));
    comeBack();
    await expect.poll(day).toEqual(["19:00 晚餐"]);
    server.giveEvents(() => ({ state: "off" }));
    comeBack();
    await expect.poll(day).toEqual([]);
    expect(strip().elements()).toEqual([]);
    unmountApps();
    server.setOffline(true);
    await visit(server, DAY, { device });
    await expect.element(page.getByRole("heading", { name: "任務" })).toBeVisible();
    expect(day()).toEqual([]);
  });
});

test("signed out, nothing of them is left on the device", async () => {
  const server = serverWith();
  server.giveEvents(() => linked(events()));
  const { device, source } = await visit(server, DAY);
  await expect.poll(day).toContain("19:00 晚餐");
  const keptThere = async () => {
    const kept = createEventsSource({
      database: eventsDatabaseOf(device.cache),
      ask: async () => err("offline"),
      now: Date.now,
      keeps: () => true,
    });
    await kept.read({ first: "2026-12-23", last: "2026-12-23" });
    return kept.getSnapshot().events.length;
  };
  await expect.poll(keptThere).toBe(events().length);
  await source.server?.signOut(new Map(), async () => undefined);
  expect(await keptThere()).toBe(0);
});

describe("linked no longer", () => {
  test("a strip says when they were read, with the way to link it again; tasks work on", async () => {
    const server = serverWith(tasks());
    server.giveEvents(() => linked(events()));
    const { device } = await visit(server, DAY, { now: new Date(2026, 11, 22, 21, 40) });
    await expect.poll(day).toContain("19:00 晚餐");
    unmountApps();
    server.giveEvents(() => ({ state: "reconnect" }));
    for (const path of [WEEK, "/month/2026-12", DAY]) {
      await visit(server, path, { device });
      await expect.element(strip()).toBeVisible();
      expect(strip().element().textContent).toContain("昨天 21:40");
      const link = strip().getByRole("link", { name: "重新連結" }).element();
      expect(link).toHaveAttribute(
        "href",
        `${server.origin}/account?ui_locales=zh-Hant#google-calendar`,
      );
      expect(link).toHaveAttribute("target", "_blank");
      expect(rowsIn(document)).toContain("19:00 晚餐");
      if (path !== DAY) unmountApps();
    }
    await page.getByRole("checkbox", { name: /打包/ }).click();
    await expect.element(page.getByRole("checkbox", { name: /打包/ })).toBeChecked();
  });
});

test.each([
  ["nothing is linked", true],
  ["the server is from before there were events", false],
])("while %s, a day and a week are as they were", async (_, knows) => {
  const server = serverWith(tasks());
  if (knows) server.giveEvents(() => ({ state: "off" }));
  await visit(server, WEEK);
  await expect.poll(() => week()[23]).toEqual(["打包"]);
  expect(document.querySelectorAll(".event-list, .events-ended")).toHaveLength(0);
  unmountApps();
  await visit(server, DAY);
  await expect.poll(day).toEqual(["打包"]);
  expect(groups()).toEqual(["任務"]);
  expect(document.querySelectorAll(".event-list, .events-ended")).toHaveLength(0);
});
