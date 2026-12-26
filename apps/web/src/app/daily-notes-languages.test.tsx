// Daily notes and their calendar in English and in Japanese: what they say, and that nothing is left in Chinese.
import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { otherLanguageIn } from "./language-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import { DAY, SETTINGS, settings } from "./today-testing.ts";

afterEach(unmountApps);

/** Today's page in `language`, its daily notes in the folder Journal, or in none. */
const openToday = async (language: Language, folder?: string) => {
  await showIn(language);
  const files = {
    "Journal/2026-12-22.md": "Rain\n",
    ...(folder === undefined ? {} : { [SETTINGS]: settings({ folder }) }),
  };
  await openAppOn(createMemoryVault({ name: "Notes", files }), DAY);
};

const PAGE = ".note-name-column, .daily-tasks, .day-note-place";

test.each([
  [
    "en",
    "Wednesday",
    "No note for this day yet. Start writing to create Journal/2026-12-23.md",
    ["Previous day", "Next day", "Choose a date"],
    "December 2026",
    ["S", "M", "T", "W", "T", "F", "S"],
    "Tuesday, December 22, 2026, has a note",
    "Wednesday, December 23, 2026, no note",
    "Days with a note",
  ],
  [
    "ja",
    "水曜日",
    "この日のノートはまだありません。書き始めると Journal/2026-12-23.md を作成します",
    ["前の日", "次の日", "日付を選択"],
    "2026年12月",
    ["日", "月", "火", "水", "木", "金", "土"],
    "2026年12月22日火曜日、ノートあり",
    "2026年12月23日水曜日、ノートなし",
    "ノートのある日",
  ],
] as const)(
  "a day with no note, and the calendar, in %s",
  async (language, weekday, place, controls, month, heads, withNote, without, legend) => {
    await openToday(language, "Journal");
    await expect.element(page.getByText(weekday)).toBeVisible();
    await expect.poll(() => textsOf(".day-note-place").join("")).toBe(place);
    const nav = document.querySelectorAll(".day-nav > [aria-label]:not([popover])");
    expect(Array.from(nav, ({ ariaLabel }) => ariaLabel)).toEqual(controls);
    expect(await otherLanguageIn(PAGE)).toEqual([]);

    await userEvent.click(page.getByRole("button", { name: controls[2] }));
    await expect.element(page.getByRole("heading", { name: month })).toBeVisible();
    expect(textsOf(".calendar th")).toEqual(heads);
    await expect.element(page.getByRole("button", { name: withNote })).toBeVisible();
    await expect.element(page.getByRole("button", { name: without })).toBeVisible();
    await expect.element(page.getByText(legend)).toBeVisible();
    expect(await otherLanguageIn(".calendar-popover")).toEqual([]);
  },
);

test.each([
  ["en", "Choose a folder…", "Choose a folder for daily notes to write today’s note here."],
  ["ja", "フォルダを選択…", "デイリーノートのフォルダを選ぶと、ここで今日のノートを書けます。"],
] as const)(
  "a day with no folder for its note, on a phone, in %s",
  async (language, choose, why) => {
    await showOnPhone();
    await openToday(language);
    await expect.element(page.getByRole("button", { name: choose })).toBeVisible();
    await expect.element(page.getByText(why)).toBeVisible();
    expect(await otherLanguageIn(PAGE)).toEqual([]);
  },
);

test.each([
  [
    "en",
    "Can’t find “Diary”. It may have been moved or deleted. Put it back, or choose another one.",
  ],
  [
    "ja",
    "「Diary」が見つかりません。移動または削除された可能性があります。元に戻すか、別のフォルダを選んでください。",
  ],
] as const)("a day whose folder is gone in %s", async (language, gone) => {
  await openToday(language, "Diary");
  await expect.element(page.getByText(gone)).toBeVisible();
});
