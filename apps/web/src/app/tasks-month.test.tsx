// 一個月 on a computer (docs/design-system.md): the weeks of a month, and the tasks of each day.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mouse } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { addressOf, openCommandPalette, showOnComputer, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { entry, SETTINGS, settings } from "./today-testing.ts";

const TASKS = ".kushi/tasks.json";

beforeEach(async () => {
  await showOnComputer();
  await page.viewport(1280, 800);
});
afterEach(async () => {
  unmountApps();
  vi.restoreAllMocks();
  await showOnComputer();
});

const open = async (
  tasks: readonly StoredTask[] | string = [],
  path = "/month/2026-12",
  files: Readonly<Record<string, string>> = {},
) => {
  await mouse.move(0, 0);
  return openAppOn(
    vaultOf({ [TASKS]: typeof tasks === "string" ? tasks : tasksFileText(tasks), ...files }),
    path,
  );
};
const month = () => textsOf(".week-range").join();
const days = () => Array.from(document.querySelectorAll(".month-day"));
const numbers = () => textsOf(".month-day-number").map(Number);
const dayLink = (name: string) => page.getByRole("link", { name, exact: true });
/** The titles on the day whose link is `name`. */
const on = (name: string) =>
  Array.from(
    dayLink(name).element().closest(".month-day")?.querySelectorAll(".task-title") ?? [],
    (title) => title.textContent,
  );
const inMonth = (title: string) => page.getByRole("button", { name: new RegExp(`^${title}`) });
const turn = (name: string) => userEvent.click(page.getByRole("button", { name, exact: true }));

describe("the days", () => {
  test("are whole weeks from Sunday, those of the months beside it fainter", async () => {
    await open();
    await expect.poll(month).toBe("2026 年 12 月");
    expect(textsOf(".month-weekdays > span")).toEqual(["日", "一", "二", "三", "四", "五", "六"]);
    expect(days()).toHaveLength(35);
    expect(numbers().slice(0, 3)).toEqual([29, 30, 1]);
    expect(numbers().slice(-3)).toEqual([31, 1, 2]);
    expect(days().filter((day) => day.hasAttribute("data-outside"))).toHaveLength(4);
    await expect
      .element(dayLink("2026 年 12 月 23 日 週三，沒有任務"))
      .toHaveAttribute("aria-current", "date");
  });

  test("are weeks from Monday where that is set, each under its day of the week", async () => {
    await open([], "/month/2026-12", { [SETTINGS]: settings({}, { weekStartsOn: "monday" }) });
    await expect
      .poll(() => textsOf(".month-weekdays > span"))
      .toEqual(["一", "二", "三", "四", "五", "六", "日"]);
    expect(numbers().slice(0, 3)).toEqual([30, 1, 2]);
    expect(numbers().slice(-3)).toEqual([1, 2, 3]);
    await expect.element(dayLink("2027 年 1 月 3 日 週日，沒有任務")).toBeVisible();
  });

  test("turned over the years, no month a page of its own; and back to this month", async () => {
    const { router } = await open();
    await expect.poll(month).toBe("2026 年 12 月");
    const { length } = router.history;
    await turn("下個月");
    await expect.poll(month).toBe("2027 年 1 月");
    expect(addressOf(router)).toBe("/month/2027-01");
    expect(days()).toHaveLength(42);
    await turn("下個月");
    await turn("這個月");
    await expect.poll(month).toBe("2026 年 12 月");
    await turn("上個月");
    await expect.poll(month).toBe("2026 年 11 月");
    expect(router.history.length).toBe(length);
  });

  test("of a month there is not: says so", async () => {
    await open([], "/month/2026-13");
    await expect.element(page.getByRole("heading", { name: "找不到筆記" })).toBeVisible();
    expect(page.getByRole("group", { name: "顯示方式" }).query()).toBeNull();
  });

  test("open their day, also of the month after; going back is to the month", async () => {
    const { router } = await open();
    await userEvent.click(dayLink("2027 年 1 月 2 日 週六，沒有任務"));
    await expect.poll(() => addressOf(router)).toBe("/day/2027-01-02");
    router.history.back();
    await expect.poll(month).toBe("2026 年 12 月");
  });

  test.each(["ja", "en"] as const)("fit in %s", async (language) => {
    await showIn(language);
    await open([storedTask("A long title that does not fit on a day", { day: "2026-12-23" })]);
    await expect.poll(() => days().length).toBe(35);
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
    expect(textsOf(".month-weekdays > span")).toHaveLength(7);
  });
});

describe("the tasks", () => {
  test("are those a week has, today's with what is overdue on its own day", async () => {
    await open([
      storedTask("還書", { day: "2026-12-21" }),
      storedTask("打包", { day: "2026-12-23" }),
      storedTask("賀年卡", { day: "2027-01-01" }),
      storedTask("沒有日期"),
      storedTask("取消的", { day: "2026-12-23", status: "cancelled" }),
    ]);
    await expect.element(inMonth("打包")).toBeVisible();
    expect(on("2026 年 12 月 21 日 週一，1 個任務")).toEqual(["還書"]);
    expect(on("2027 年 1 月 1 日 週五，1 個任務")).toEqual(["賀年卡"]);
    expect(document.querySelector(".month-days")?.textContent).not.toContain("沒有日期");
    // As overdue as in the list, by its colour alone: there is no room to say it.
    const overdue = inMonth("還書").element().closest(".task-row");
    expect(overdue?.hasAttribute("data-overdue")).toBe(true);
  });

  test("more than there is room for: the last line says how many, and opens the day", async () => {
    const titles = Array.from({ length: 9 }, (_, index) => `任務 ${index + 1}`);
    const { router } = await open(
      titles.map((title) => storedTask(title, { day: "2026-12-29" })),
      "/month/2026-12",
    );
    const name = "2026 年 12 月 29 日 週二，9 個任務";
    await expect.element(dayLink(name)).toBeVisible();
    const more = page.getByRole("link", { name: /^還有 \d+ 個$/u });
    const count = Number(/\d+/u.exec(more.element().textContent)?.[0]);
    expect(on(name)).toEqual(titles.slice(0, 9 - count));
    // All of it in sight.
    const cell = more.element().closest(".month-day")?.getBoundingClientRect();
    expect(more.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(cell?.bottom ?? 0);
    // A taller window has room for more.
    await page.viewport(1280, 1200);
    await expect.poll(() => on(name).length).toBeGreaterThan(9 - count);
    await page.viewport(1280, 800);
    await expect.poll(() => on(name).length).toBe(9 - count);
    await userEvent.click(more);
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-29");
  });

  test("are done with a click, and open over the month", async () => {
    const { vault, router, clock } = await open([storedTask("打包", { day: "2026-12-23" })]);
    await userEvent.click(inMonth("打包"));
    await expect
      .element(page.getByRole("dialog").getByRole("heading", { name: "打包", level: 1 }))
      .toHaveFocus();
    expect(addressOf(router)).toBe("/month/2026-12");
    await userEvent.keyboard("{Escape}");
    await expect.element(inMonth("打包")).toHaveFocus();
    await userEvent.click(page.getByRole("checkbox", { name: "打包" }));
    clock.advance(1000);
    await expect.poll(() => storedFile(vault).tasks[0]?.status).toBe("done");
  });

  test("a date changed in the dialog moves it to that day", async () => {
    const { vault, clock } = await open([storedTask("打包", { day: "2026-12-23" })]);
    await userEvent.click(inMonth("打包"));
    await userEvent.click(page.getByRole("button", { name: "今天，「打包」的日期" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/u }));
    await userEvent.click(page.getByRole("button", { name: "關閉", exact: true }));
    expect(on("2026 年 12 月 24 日 週四，1 個任務")).toEqual(["打包"]);
    await expect.element(inMonth("打包")).toHaveFocus();
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "打包")).toEqual([{ day: "2026-12-24" }]);
  });

  test("that cannot be changed can be read, and the reason is said once", async () => {
    await open("{", "/month/2026-12");
    await expect.element(page.getByRole("button", { name: "再試一次" })).toBeVisible();
    expect(days()).toHaveLength(35);
    expect(document.querySelectorAll(".tasks-off")).toHaveLength(1);
  });

  test("and the days are reached with Tab, in the order of the month", async () => {
    await open([storedTask("打包", { day: "2026-12-01" })]);
    await expect.element(inMonth("打包")).toBeVisible();
    dayLink("2026 年 12 月 1 日 週二，1 個任務").element().focus();
    const reached: (string | null | undefined)[] = [];
    for (let presses = 0; presses < 3; presses++) {
      await userEvent.keyboard("{Tab}");
      const focused = document.activeElement;
      reached.push(focused?.getAttribute("aria-label") ?? focused?.textContent);
    }
    expect(reached).toEqual(["打包", "打包，過期", "2026 年 12 月 2 日 週三，沒有任務"]);
  });
});

test("the command 一個月 opens this month, which is 今天 in the sidebar; and changes nothing there", async () => {
  const { router } = await open([], "/tasks");
  await openCommandPalette();
  await userEvent.keyboard("一個月{Enter}");
  await expect.poll(month).toBe("2026 年 12 月");
  expect(addressOf(router)).toBe("/month/2026-12");
  await expect.element(entry()).toHaveAttribute("aria-current", "page");
  const { length } = router.history;
  await openCommandPalette();
  await userEvent.keyboard("一個月{Enter}");
  expect(router.history.length).toBe(length);
  await turn("下個月");
  await expect.element(entry()).not.toHaveAttribute("aria-current");
});
