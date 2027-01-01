// 日｜週｜月, the ways to look at 今天 and the days around it: going between them, and their addresses.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { clickBeside, shown } from "./panes-testing.ts";
import {
  addressOf,
  openCommandPalette,
  runInPalette,
  showOnComputer,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { DAY, diary, entry, NOTE, SETTINGS, settings } from "./today-testing.ts";

const TASKS = ".kushi/tasks.json";

beforeEach(() => showOnComputer());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const switchTo = (name: string) =>
  page.getByRole("group", { name: "顯示方式" }).getByRole("button", { name, exact: true });
const range = () => textsOf(".week-range").join();
const tasksLink = () => page.getByRole("link", { name: "任務", exact: true });

describe("日｜週｜月", () => {
  test("go to the week of the day shown, and back to the same day; each is one page to go back over", async () => {
    const { router } = await openAppOn(diary(), "/n/日記/2026-12-22.md");
    await expect.element(switchTo("日")).toHaveAttribute("aria-pressed", "true");
    const { length } = router.history;
    await userEvent.click(switchTo("週"));
    await expect.poll(range).toBe("12/20 – 12/26");
    expect(addressOf(router)).toBe("/week/2026-12-22");
    await expect.element(switchTo("週")).toHaveAttribute("aria-pressed", "true");
    await expect.element(switchTo("週")).toHaveFocus();
    await userEvent.click(switchTo("日"));
    await expect.poll(() => addressOf(router)).toBe("/n/日記/2026-12-22.md");
    expect(router.history.length).toBe(length + 2);
    router.history.back();
    await expect.poll(range).toBe("12/20 – 12/26");
  });

  test("go to the month of the day shown, and from it to the same day; from another, to its first", async () => {
    const { router } = await openAppOn(diary(), "/n/日記/2026-12-22.md");
    await userEvent.click(switchTo("月"));
    await expect.poll(range).toBe("2026 年 12 月");
    expect(addressOf(router)).toBe("/month/2026-12");
    expect(router.state.location.search).toEqual({ day: "2026-12-22" });
    await userEvent.click(switchTo("週"));
    await expect.poll(() => addressOf(router)).toBe("/week/2026-12-22");
    router.history.back();
    await expect.poll(range).toBe("2026 年 12 月");
    await userEvent.click(switchTo("日"));
    await expect.poll(() => addressOf(router)).toBe("/n/日記/2026-12-22.md");
    router.history.back();
    await expect.poll(range).toBe("2026 年 12 月");
    await userEvent.click(page.getByRole("button", { name: "下個月" }));
    await userEvent.click(switchTo("週"));
    await expect.poll(() => addressOf(router)).toBe("/week/2027-01-01");
  });

  test("on a day with no note yet; the weeks turned to are not pages of their own", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await userEvent.click(switchTo("週"));
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    expect(range()).toBe("12/27 – 1/2");
    await expect.poll(() => addressOf(router)).toBe("/week/2026-12-30");
    await userEvent.click(switchTo("日"));
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-30");
    router.history.back();
    await expect.poll(range).toBe("12/27 – 1/2");
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe(DAY);
  });

  test("are on neither another note nor the task page", async () => {
    await openAppOn(diary(), "/n/想法.md");
    await expect.element(page.getByRole("heading", { name: "想法" }).first()).toBeVisible();
    await expect.element(switchTo("週")).not.toBeInTheDocument();
    await userEvent.click(tasksLink());
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
    expect(page.getByRole("group", { name: "顯示方式" }).query()).toBeNull();
  });

  test("today or its week shown, 今天 is the current item; it opens the day", async () => {
    const { router } = await openAppOn(diary(), "/week/2026-12-25");
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    await expect.element(entry()).not.toHaveAttribute("aria-current");
    await userEvent.click(page.getByRole("button", { name: "這一週" }));
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
    await expect.element(tasksLink()).not.toHaveAttribute("aria-current");
    await userEvent.click(entry());
    await expect.poll(() => addressOf(router)).toBe(DAY);
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
  });

  test("with weeks from Monday, a Sunday is in the week before it: 今天 and the command 一週 go by that", async () => {
    const { router } = await openAppOn(
      diary({ [SETTINGS]: settings({ folder: "日記" }, { weekStartsOn: "monday" }) }),
      "/week/2026-12-21",
      new Date(2026, 11, 27, 9),
    );
    await expect.poll(range).toBe("12/21 – 12/27");
    await expect.element(entry()).toHaveAttribute("aria-current", "page");
    await runInPalette("一週");
    expect(addressOf(router)).toBe("/week/2026-12-21");
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    await expect.poll(range).toBe("12/28 – 1/3");
    await expect.element(entry()).not.toHaveAttribute("aria-current");
  });

  test("on a phone are under the top bar", async () => {
    await showOnPhone();
    const { router } = await openAppOn(diary({ [NOTE]: "早\n" }), `/n/${NOTE}`);
    await userEvent.click(switchTo("週"));
    await expect.poll(range).toBe("12/20 – 12/26");
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
    await userEvent.click(switchTo("日"));
    await expect.poll(() => addressOf(router)).toBe(`/n/${NOTE}`);
  });
});

describe("the address of a week", () => {
  test("of no day there is says so", async () => {
    await openAppOn(vaultOf(), "/week/2026-02-30");
    await expect.element(page.getByRole("heading", { name: "找不到筆記" })).toBeVisible();
    expect(page.getByRole("group", { name: "顯示方式" }).query()).toBeNull();
  });

  test("as it was before leads to the week of today in its place; the list was the task page", async () => {
    const { router } = await openAppOn(
      vaultOf({ [TASKS]: tasksFileText([storedTask("打包", { day: "2026-12-23" })]) }),
      "/tasks?view=week&tag=2026-12",
    );
    await expect.poll(range).toBe("12/20 – 12/26");
    expect(addressOf(router)).toBe("/week/2026-12-23");
    expect(router.history.length).toBe(1);
    router.history.push("/tasks?view=list");
    await expect.element(page.getByRole("heading", { name: "任務", level: 1 })).toBeVisible();
  });
});

describe("the command 一週", () => {
  test("opens the week of today, and changes nothing there", async () => {
    const { router } = await openAppOn(diary(), "/");
    await openCommandPalette();
    await userEvent.keyboard("一週{Enter}");
    await expect.poll(range).toBe("12/20 – 12/26");
    const { length } = router.history;
    await runInPalette("一週");
    await userEvent.click(page.getByRole("button", { name: "下一週" }));
    expect(router.history.length).toBe(length);
    await runInPalette("一週");
    await expect.poll(range).toBe("12/20 – 12/26");
  });
});

test("side by side, each pane has its own week or day", async () => {
  await openAppOn(vaultOf({ [SETTINGS]: settings() }), "/week/2026-12-23");
  await clickBeside(entry());
  await expect.poll(shown).toEqual(["一週", "「2026-12-23」"]);
  await userEvent.click(switchTo("週").last());
  await expect.poll(shown).toEqual(["一週", "「一週」"]);
  await userEvent.click(page.getByRole("button", { name: "下一週" }).last());
  await expect.poll(() => textsOf(".week-range")).toEqual(["12/20 – 12/26", "12/27 – 1/2"]);
  await userEvent.click(switchTo("月").first());
  await expect.poll(shown).toEqual(["「一個月」", "一週"]);
  await expect.poll(() => textsOf(".week-range")).toEqual(["2026 年 12 月", "12/27 – 1/2"]);
});
