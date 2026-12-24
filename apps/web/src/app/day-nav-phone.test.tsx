import { panic } from "@kushi/core/lib/result/index.ts";
// Going from day to day in the phone layout: under the name, the calendar in a Bottom Sheet.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  after,
  before,
  calendar,
  calendarButton,
  dayIn,
  month,
  nav,
  today,
} from "./day-nav-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { addressOf, emulateTouchScreen, showOnPhone, unmountApps } from "./testing.tsx";
import { DAY, diary, editorText } from "./today-testing.ts";

beforeEach(() => showOnPhone());
afterEach(unmountApps);

const boxOf = (element: Element) => element.getBoundingClientRect();
const openCalendar = async () => {
  await userEvent.click(calendarButton());
  await expect.element(calendar()).toBeVisible();
};

test("they are under the name, from its left edge", async () => {
  await openAppOn(diary(), DAY);
  await expect.element(nav()).toBeVisible();
  const name = boxOf(page.getByRole("heading", { level: 1, name: "2026-12-23" }).element());
  expect(boxOf(nav().element()).top).toBeGreaterThanOrEqual(name.bottom);
  const icon = nav().element().querySelector("svg") ?? panic("no icon in the nav");
  expect(boxOf(icon).left).toBe(name.left);
});

describe("the calendar, in a Bottom Sheet", () => {
  test("a day chosen opens, right after the page it was on", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await openCalendar();
    expect(boxOf(calendar().element()).bottom).toBe(844);
    await userEvent.click(calendar().getByRole("button", { name: "上個月" }));
    expect(month()).toBe("2026 年 11 月");
    await userEvent.click(calendar().getByRole("button", { name: "下個月" }));
    await userEvent.click(dayIn("2026 年 12 月 22 日"));
    await expect.poll(editorText).toBe("昨天的");
    await expect.element(calendar()).not.toBeInTheDocument();
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe(DAY);
  });

  test("the system's back, Esc and a tap outside close it, staying on the day", async () => {
    const { router } = await openAppOn(diary(), DAY);
    for (const close of [
      async () => router.history.back(),
      () => userEvent.keyboard("{Escape}"),
      () => mouse.click(195, 100),
    ]) {
      await openCalendar();
      await close();
      await expect.element(calendar()).not.toBeInTheDocument();
      await expect.element(calendarButton()).toHaveFocus();
      expect(addressOf(router)).toBe(DAY);
    }
  });

  test("the month's buttons stay where they are, however many weeks it has", async () => {
    await openAppOn(diary(), "/day/2026-11-30");
    await openCalendar();
    const button = calendar().getByRole("button", { name: "下個月" });
    const { top } = boxOf(button.element());
    await userEvent.click(button);
    expect(boxOf(button.element()).top).toBe(top);
  });

  test.runIf(inChromium).each([390, 320])(
    "at %ipx all there is to tap is 44px, and nothing scrolls sideways",
    async (width) => {
      await showOnPhone(width, 700);
      await emulateTouchScreen();
      await openAppOn(diary(), DAY);
      for (const each of [before(), today(), after(), calendarButton()]) {
        const { width: wide, height } = boxOf(each.element());
        expect(Math.min(wide, height)).toBeGreaterThanOrEqual(44);
      }
      await openCalendar();
      for (const each of calendar().getByRole("button").elements()) {
        const { width: wide, height } = boxOf(each);
        expect(Math.min(wide, height)).toBeGreaterThanOrEqual(44);
      }
      expect(document.documentElement.scrollWidth).toBe(width);
      expect(calendar().element().scrollWidth).toBe(width);
    },
  );
});
