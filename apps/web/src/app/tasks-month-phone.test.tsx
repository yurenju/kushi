// 一個月 on a phone and in a narrow pane: days with a dot, and the tasks of the one chosen under them.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { addressOf, showOnComputer, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import { clickBeside } from "./panes-testing.ts";
import {
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

beforeEach(() => showOnPhone());
afterEach(async () => {
  unmountApps();
  vi.restoreAllMocks();
  await showOnComputer();
});

const open = (path = "/month/2026-12") =>
  openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("打包", { day: "2026-12-23" }),
        storedTask("聚餐", { day: "2026-12-31" }),
        storedTask("洗碗", { day: "2026-12-31" }),
      ]),
    }),
    path,
  );
const day = (name: string) => page.getByRole("button", { name, exact: true });
const NEW_YEARS_EVE = "2026 年 12 月 31 日 週四，2 個任務";
const chosen = () => textsOf(".week-day-name").join();

test("has a dot on the days with tasks, and those of today under it", async () => {
  await open();
  await expect
    .element(day("2026 年 12 月 23 日 週三，1 個任務"))
    .toHaveAttribute("aria-pressed", "true");
  expect(document.querySelectorAll(".month-day-dot")).toHaveLength(2);
  expect(taskTitles()).toEqual(["打包"]);
  expect(chosen()).toContain("12/23");
  expect(document.documentElement.scrollWidth).toBe(innerWidth);
});

test("a day tapped is chosen: its tasks, one added to it, and the way to it", async () => {
  const { router, vault, clock } = await open();
  const { length } = router.history;
  await userEvent.click(day(NEW_YEARS_EVE));
  await expect.element(day(NEW_YEARS_EVE)).toHaveAttribute("aria-pressed", "true");
  expect(taskTitles()).toEqual(["聚餐", "洗碗"]);
  expect(router.state.location.search).toEqual({ day: "2026-12-31" });
  expect(router.history.length).toBe(length);
  await userEvent.click(page.getByRole("textbox", { name: "新增任務" }));
  await userEvent.keyboard("倒數{Enter}");
  await expect.poll(taskTitles).toContain("倒數");
  clock.advance(1000);
  await expect.poll(() => storedFile(vault).tasks.at(-1)?.day).toBe("2026-12-31");
  await userEvent.click(page.getByRole("link", { name: "打開這一天" }));
  await expect.poll(() => addressOf(router)).toBe("/day/2026-12-31");
});

test("a task opens its page; back, the day chosen is as it was, and the focus on the task", async () => {
  const { router } = await open();
  await userEvent.click(day(NEW_YEARS_EVE));
  await userEvent.click(page.getByRole("button", { name: "聚餐", exact: true }));
  await expect.element(page.getByRole("button", { name: "返回", exact: true })).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
  await expect.element(day(NEW_YEARS_EVE)).toHaveAttribute("aria-pressed", "true");
  expect(router.state.location.search).toEqual({ day: "2026-12-31" });
  await expect.element(page.getByRole("button", { name: "聚餐", exact: true })).toHaveFocus();
});

test("日｜週｜月 keep to the day chosen", async () => {
  const { router } = await open();
  const switchTo = (name: string) =>
    userEvent.click(
      page.getByRole("group", { name: "顯示方式" }).getByRole("button", { name, exact: true }),
    );
  await userEvent.click(day(NEW_YEARS_EVE));
  await switchTo("週");
  await expect.poll(() => addressOf(router)).toBe("/week/2026-12-31");
  await switchTo("月");
  await expect.poll(() => router.state.location.search).toEqual({ day: "2026-12-31" });
  await switchTo("日");
  await expect.poll(() => addressOf(router)).toBe("/day/2026-12-31");
});

test("past midnight, the day typed on stays, until the month is gone back to", async () => {
  const { clock } = await openAppOn(vaultOf(), "/month/2026-12", new Date(2026, 11, 30, 23, 59));
  await userEvent.click(page.getByRole("textbox", { name: "新增任務" }));
  await userEvent.keyboard("倒數");
  clock.advance(120_000);
  await expect
    .element(day("2026 年 12 月 31 日 週四，沒有任務"))
    .toHaveAttribute("aria-current", "date");
  expect(chosen()).toContain("12/30");
  await expect.element(page.getByRole("textbox", { name: "新增任務" })).toHaveValue("倒數");
  await userEvent.click(day("2026 年 12 月 31 日 週四，沒有任務"));
  expect(chosen()).toContain("12/31");
  await userEvent.click(day("2026 年 12 月 30 日 週三，沒有任務"));
  await userEvent.click(page.getByRole("button", { name: "這個月" }));
  expect(chosen()).toContain("12/31");
});

test("a chosen day no month has on screen is not one: the first is", async () => {
  await open("/month/2027-02?day=2026-12-31");
  await expect
    .element(day("2027 年 2 月 1 日 週一，沒有任務"))
    .toHaveAttribute("aria-pressed", "true");
});

test("a narrow pane on a computer has the same, and the days with their tasks once wide again", async () => {
  await showOnComputer();
  await page.viewport(1280, 800);
  await open();
  await expect.poll(() => document.querySelectorAll(".month-day-link").length).toBe(35);
  await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
  await expect.element(day(NEW_YEARS_EVE)).toBeVisible();
  await page.viewport(1900, 800);
  await expect.poll(() => document.querySelectorAll(".month-day-link").length).toBe(35);
});
