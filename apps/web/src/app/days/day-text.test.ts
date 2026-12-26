import { expect, test } from "vitest";
import { showIn } from "../../lib/i18n/testing.ts";
import {
  dateInFull,
  dayLabel,
  monthAndDay,
  monthName,
  quickDayName,
  weekdayAndDate,
  weekdayName,
} from "./day-text.ts";

const TODAY = "2026-12-23";
const DAYS = ["2026-12-23", "2026-12-24", "2026-12-21", "2026-12-28", "2027-12-23", "2025-12-20"];
const labels = () => DAYS.map((day) => dayLabel(day, TODAY, "open"));

test("the day of a task reads as each language writes it", async () => {
  expect(labels()).toEqual([
    "今天",
    "明天",
    "12/21 過期",
    "12/28 週一",
    "2027/12/23 週四",
    "2025/12/20 過期",
  ]);
  await showIn("en");
  expect(labels()).toEqual([
    "Today",
    "Tomorrow",
    "Dec 21, overdue",
    "Mon, Dec 28",
    "Thu, Dec 23, 2027",
    "Dec 20, 2025, overdue",
  ]);
  await showIn("ja");
  expect(labels()).toEqual([
    "今日",
    "明日",
    "12月21日 期限切れ",
    "12月28日(月)",
    "2027年12月23日(木)",
    "2025年12月20日 期限切れ",
  ]);
});

test("that of a finished one is the date alone", async () => {
  expect(dayLabel("2026-12-21", TODAY, "done")).toBe("12/21");
  await showIn("en");
  expect(dayLabel("2026-12-21", TODAY, "cancelled")).toBe("Dec 21");
});

test("a day in full, its month, its day of the week, and the short form in a menu", async () => {
  const written = () => [
    dateInFull(TODAY),
    monthName("2026-12"),
    weekdayName(TODAY),
    weekdayAndDate(TODAY, TODAY),
    weekdayAndDate("2028-01-02", TODAY),
    monthAndDay("2027-01-04"),
    quickDayName("nextMonday"),
  ];
  expect(written()).toEqual([
    "2026 年 12 月 23 日 週三",
    "2026 年 12 月",
    "週三",
    "週三 12/23",
    "週日 2028/1/2",
    "1/4",
    "下週一",
  ]);
  await showIn("en");
  expect(written()).toEqual([
    "Wednesday, December 23, 2026",
    "December 2026",
    "Wednesday",
    "Wed, Dec 23",
    "Sun, Jan 2, 2028",
    "Jan 4",
    "Next Monday",
  ]);
  await showIn("ja");
  expect(written()).toEqual([
    "2026年12月23日水曜日",
    "2026年12月",
    "水曜日",
    "12月23日(水)",
    "2028年1月2日(日)",
    "1月4日",
    "次の月曜日",
  ]);
});
