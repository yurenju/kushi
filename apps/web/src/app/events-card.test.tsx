// The card (行程小卡) an event (行程) opens: what it says, where it is, and
// the ways to close it, on a computer and on a phone.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { CalendarEvent } from "@kushi/core/core/events/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import {
  CLUB,
  forgetDevices,
  linked,
  serverWith,
  timed,
  visit,
  wholeDays,
} from "./events/testing.ts";
import { storedTask } from "./tasks/testing.ts";
import { addressOf, showOnComputer, showOnPhone, textsOf, unmountApps } from "./testing.tsx";

afterEach(async () => {
  unmountApps();
  await showOnComputer();
  await forgetDevices();
});

const DAY = "/day/2026-12-23";
const WEEK = "/week/2026-12-23";
const MONTH = "/month/2026-12";
const LINK = "https://www.google.com/calendar/event?eid=made-up";

const dinner = timed("和阿明吃晚飯", [23, "19:00"], [23, "20:30"], {
  location: "車站前的拉麵店",
  description: "<img src=x onerror=alert(1)>\n記得帶傘",
  link: LINK,
});

const open = async (events: readonly CalendarEvent[], path: string) => {
  await mouse.move(0, 0);
  const server = serverWith([storedTask("打包", { day: "2026-12-23" })]);
  server.giveEvents(() => linked(events));
  return { server, ...(await visit(server, path)) };
};
const event = (title: string) => page.getByRole("button", { name: new RegExp(title) }).first();
const card = (title: string) => page.getByRole("dialog", { name: title });
const cards = () => page.getByRole("dialog").elements().length;
/** What the card says under the title: when, then each field with its name. */
const said = (): { readonly when: string; readonly fields: Readonly<Record<string, string>> } => ({
  when: textsOf(".event-details-when").join(),
  fields: Object.fromEntries(
    Array.from(document.querySelectorAll(".event-details dl > div"), (field) => [
      field.querySelector("dt")?.textContent ?? "",
      field.querySelector("dd")?.textContent ?? "",
    ]),
  ),
});

describe("what it says", () => {
  test("title, when, where, the description as plain text, the calendar, and the way to Google", async () => {
    await open([dinner], DAY);
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.element(card("和阿明吃晚飯")).toBeVisible();
    await expect
      .element(card("和阿明吃晚飯").getByRole("heading", { name: "和阿明吃晚飯" }))
      .toBeVisible();
    expect(said()).toEqual({
      when: "週三 12/23，19:00 – 20:30",
      fields: {
        地點: "車站前的拉麵店",
        說明: "<img src=x onerror=alert(1)>\n記得帶傘",
        日曆: "我的行程",
      },
    });
    expect(document.querySelector(".event-details img")).toBeNull();
    const link = card("和阿明吃晚飯").getByRole("link", { name: "在 Google Calendar 打開" });
    await expect.element(link).toHaveAttribute("href", LINK);
    await expect.element(link).toHaveAttribute("target", "_blank");
    await expect.element(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  test.each([
    [wholeDays("甲", "2026-12-23"), "週三 12/23，整天"],
    [wholeDays("甲", "2026-12-22", "2026-12-24"), "週二 12/22 – 週四 12/24"],
    [timed("甲", [22, "22:00"], [23, "06:00"]), "週二 12/22 22:00 – 週三 12/23 06:00"],
    [timed("甲", [23, "20:00"], [24, "00:00"]), "週三 12/23，20:00 – 00:00"],
    [timed("甲", [22, "10:00"], [24, "00:00"]), "週二 12/22 10:00 – 週四 12/24 00:00"],
    [timed("甲", [23, "20:00"], [23, "20:00"]), "週三 12/23，20:00"],
  ])("when it is: %#", async (shown, when) => {
    await open([{ ...shown, calendar: CLUB.id }], DAY);
    await userEvent.click(event("甲"));
    await expect.element(card("甲")).toBeVisible();
    // What it does not have is not written.
    expect(said()).toEqual({ when, fields: { 日曆: "讀書會" } });
    expect(card("甲").getByRole("link").elements()).toEqual([]);
  });

  test("in English too", async () => {
    await showIn("en");
    await open([timed("Dinner", [22, "22:00"], [23, "06:00"])], DAY);
    await userEvent.click(event("Dinner"));
    await expect.element(card("Dinner")).toBeVisible();
    expect(said().when.replaceAll("\u202f", " ")).toBe(
      "Tue, Dec 22, 10:00 PM – Wed, Dec 23, 6:00 AM",
    );
  });
});

describe("on a computer", () => {
  test("Esc, × and a click outside close it, the focus back on the event", async () => {
    await open([dinner], WEEK);
    await expect.element(event("和阿明吃晚飯")).toBeVisible();
    const closing = [
      () => userEvent.keyboard("{Escape}"),
      () => userEvent.click(card("和阿明吃晚飯").getByRole("button", { name: "關閉" })),
      // On nothing that takes the focus.
      () => mouse.click(700, 780),
    ];
    for (const close of closing) {
      await userEvent.click(event("和阿明吃晚飯"));
      await expect.element(card("和阿明吃晚飯")).toBeVisible();
      await expect
        .poll(() => document.activeElement)
        .toBe(card("和阿明吃晚飯").getByRole("button", { name: "關閉" }).element());
      await close();
      await expect.poll(cards).toBe(0);
      await expect.poll(() => document.activeElement).toBe(event("和阿明吃晚飯").element());
    }
    // Pressed again, the event closes it too.
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.poll(cards).toBe(1);
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.poll(cards).toBe(0);
  });

  test("the keyboard alone opens and closes it", async () => {
    await open([dinner], MONTH);
    await expect.element(event("和阿明吃晚飯")).toBeVisible();
    const button = event("和阿明吃晚飯").element();
    if (button instanceof HTMLElement) button.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(cards).toBe(1);
    await userEvent.keyboard("{Escape}");
    await expect.poll(cards).toBe(0);
    expect(document.activeElement).toBe(button);
  });

  test("another event pressed opens its own in place of it", async () => {
    await open([dinner, timed("看牙醫", [21, "10:30"], [21, "11:15"])], WEEK);
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.element(card("和阿明吃晚飯")).toBeVisible();
    await userEvent.click(event("看牙醫"));
    await expect.element(card("看牙醫")).toBeVisible();
    await expect.poll(cards).toBe(1);
    expect(card("看牙醫").element().contains(document.activeElement)).toBe(true);
  });

  test.each([
    ["the last column, low down", WEEK, 1280, 700],
    ["the last row of the month", MONTH, 1280, 700],
    ["days under one another", WEEK, 960, 640],
    ["a day", DAY, 1000, 420],
  ])(
    "it stays in the window, and what is long scrolls in it: %s",
    async (_, path, width, height) => {
      await page.viewport(width, height);
      const on = path === DAY ? "2026-12-23" : path === WEEK ? "2026-12-26" : "2027-01-02";
      const long = wholeDays("很長", on, on, { description: "一行說明\n".repeat(80), link: LINK });
      await open(
        [...Array.from({ length: 2 }, (_each, at) => wholeDays(`第 ${at} 個`, on)), long],
        path,
      );
      await expect.element(event("很長")).toBeInTheDocument();
      event("很長").element().scrollIntoView({ block: "end" });
      await userEvent.click(event("很長"));
      await expect.element(card("很長")).toBeVisible();
      const { left, right, top, bottom } = card("很長").element().getBoundingClientRect();
      expect(Math.min(left, top, innerWidth - right, innerHeight - bottom)).toBeGreaterThanOrEqual(
        0,
      );
      const text = document.querySelector(".event-details-scroll");
      expect(text?.scrollHeight).toBeGreaterThan(text?.clientHeight ?? Infinity);
      // Always in sight.
      await expect.element(card("很長").getByRole("link")).toBeInViewport({ ratio: 1 });
    },
  );

  test("it stays beside its event as the page scrolls and the window narrows", async () => {
    await page.viewport(960, 640);
    await open([dinner], WEEK);
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.element(card("和阿明吃晚飯")).toBeVisible();
    const row = () => event("和阿明吃晚飯").element().getBoundingClientRect();
    const box = () => card("和阿明吃晚飯").element().getBoundingClientRect();
    event("和阿明吃晚飯").element().closest(".week-day")?.scrollIntoView({ block: "start" });
    // There is room under it now.
    await expect.poll(() => Math.round(box().top - row().bottom)).toBe(4);
    await page.viewport(760, 640);
    await expect.poll(() => innerWidth).toBe(760);
    await expect.poll(() => Math.round(box().left - row().left)).toBe(0);
    expect(box().right).toBeLessThanOrEqual(760);
  });

  test("offline it opens all the same, and a task opens its own dialog", async () => {
    const { server, device } = await open([dinner], WEEK);
    await expect.element(event("和阿明吃晚飯")).toBeVisible();
    await expect.element(event("^打包")).toBeVisible();
    unmountApps();
    server.setOffline(true);
    await visit(server, WEEK, { device });
    await userEvent.click(event("和阿明吃晚飯"));
    await expect.element(card("和阿明吃晚飯")).toBeVisible();
    expect(said().fields).toHaveProperty("地點", "車站前的拉麵店");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(event("^打包"));
    await expect.element(card("打包")).toBeVisible();
  });
});

describe("on a phone", () => {
  test("it comes from the bottom; the system's back, × and Esc close it", async () => {
    await showOnPhone();
    const { router } = await open([dinner], WEEK);
    await expect.element(event("和阿明吃晚飯")).toBeVisible();
    const closing = [
      async () => router.history.back(),
      () => userEvent.click(card("和阿明吃晚飯").getByRole("button", { name: "關閉" })),
      () => userEvent.keyboard("{Escape}"),
      () => mouse.click(195, 20),
    ];
    for (const close of closing) {
      await userEvent.click(event("和阿明吃晚飯"));
      await expect.element(card("和阿明吃晚飯")).toBeVisible();
      expect(card("和阿明吃晚飯").element().getBoundingClientRect().bottom).toBe(innerHeight);
      expect(said().when).toBe("週三 12/23，19:00 – 20:30");
      await close();
      await expect.poll(cards).toBe(0);
      expect(document.activeElement).toBe(event("和阿明吃晚飯").element());
      expect(addressOf(router)).toBe(WEEK);
    }
  });

  test("also under the month, and over a day", async () => {
    await showOnPhone();
    for (const path of [MONTH, DAY]) {
      await open([dinner], path);
      await userEvent.click(event("和阿明吃晚飯"));
      await expect.element(card("和阿明吃晚飯")).toBeVisible();
      unmountApps();
    }
  });
});
