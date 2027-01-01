// Going from day to day: 前一天, 今天, 後一天 and the calendar (月曆) beside a daily note's name.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { mouse } from "../editor/view/testing.ts";
import {
  after,
  before,
  calendar,
  calendarButton,
  dayIn,
  daysThat,
  dayWithFocus,
  month,
  nav,
  today,
} from "./day-nav-testing.ts";
import { openAppOn } from "./tasks/testing.ts";
import {
  addressOf,
  comeBack,
  pageScroller,
  textsOf,
  unmountApps,
  withHeldReads,
} from "./testing.tsx";
import {
  DAY,
  diary,
  editorText,
  filesOf,
  hint,
  NOTE,
  ready,
  SETTINGS,
  settings,
  typeOn,
} from "./today-testing.ts";
import { editor } from "./typing-testing.ts";

afterEach(unmountApps);

const openCalendar = async () => {
  await userEvent.click(calendarButton());
  await expect.element(calendar()).toBeVisible();
};

describe("the day before, the day after and today", () => {
  test("follow the calendar, not the notes: over days with none, a month's and a year's end", async () => {
    const { vault, router } = await openAppOn(
      diary({ "日記/2027-01-02.md": "明年\n" }),
      "/day/2026-12-31",
    );
    const files = await filesOf(vault);
    await ready();
    await userEvent.click(after());
    await expect.poll(() => addressOf(router)).toBe("/day/2027-01-01");
    await expect.element(page.getByRole("heading", { name: "2027-01-01" })).toBeVisible();
    // One with a note is that note, at its own address.
    await userEvent.click(after());
    await expect.poll(editorText).toBe("明年");
    expect(addressOf(router)).toBe("/n/日記/2027-01-02.md");
    await userEvent.click(before());
    await expect.poll(() => addressOf(router)).toBe("/day/2027-01-01");
    await userEvent.click(before());
    await userEvent.click(before());
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-30");
    for (let day = 29; day >= 23; day -= 1) {
      await userEvent.click(before());
      await expect.poll(() => addressOf(router)).toBe(`/day/2026-12-${day}`);
    }
    await userEvent.click(before());
    await expect.poll(editorText).toBe("昨天的");
    // Only looked at, no day was given a note.
    expect(await filesOf(vault)).toEqual(files);
  });

  test("today is one press away, and back leads through the days", async () => {
    const { router } = await openAppOn(diary(), "/day/2026-11-30");
    await ready();
    await userEvent.click(after());
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-01");
    await userEvent.click(today());
    await expect.poll(() => addressOf(router)).toBe(DAY);
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-01");
  });

  test("each says which day it leads to", async () => {
    await openAppOn(diary(), DAY);
    await expect.element(before()).toHaveAccessibleDescription("2026 年 12 月 22 日 週二");
    await expect.element(after()).toHaveAccessibleDescription("2026 年 12 月 24 日 週四");
  });

  test("a day begun there goes to its month's folder, and has the same beside its name", async () => {
    const { vault, clock, router } = await openAppOn(
      diary({ [SETTINGS]: settings({ folder: "日記", subfolders: "month" }) }),
      "/n/日記/2026-12-22.md",
    );
    await expect.poll(editorText).toBe("昨天的");
    await userEvent.click(after());
    await userEvent.click(after());
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-24");
    await ready();
    await typeOn("明天的事");
    clock.advance(1000);
    const path = "日記/2026/2026-12/2026-12-24.md";
    await expect.poll(() => vault.textOf(path)).toBe("明天的事");
    await expect.poll(() => addressOf(router)).toBe(`/n/${path}`);
    await expect.element(nav()).toBeVisible();
  });

  test("are there only for a day: not on another note, nor one named by a day elsewhere", async () => {
    const { router } = await openAppOn(diary({ "2026-12-20.md": "不是日記\n" }), "/n/想法.md");
    await expect.poll(editorText).toBe("# 想法");
    await expect.element(nav()).not.toBeInTheDocument();
    await router.navigate({ to: "/n/$", params: { _splat: "2026-12-20.md" } });
    await expect.poll(editorText).toBe("不是日記");
    await expect.element(nav()).not.toBeInTheDocument();
    await router.navigate({ to: "/n/$", params: { _splat: "日記/2026-12-22.md" } });
    await expect.element(nav()).toBeVisible();
  });

  test("pressed by key, they keep the focus from day to day; by mouse, it is for typing", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await ready();
    after().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-24");
    await expect.element(after()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-25");
    await expect.element(after()).toHaveFocus();
    // One with a note as well.
    before().element().focus();
    for (const at of ["/day/2026-12-24", DAY, "/n/日記/2026-12-22.md"]) {
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => addressOf(router)).toBe(at);
      await expect.element(before()).toHaveFocus();
    }
    await userEvent.click(after());
    await expect.poll(() => addressOf(router)).toBe(DAY);
    await ready();
  });

  test("a click made by a key keeps the focus however many presses the browser counts for it", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await ready();
    // As Firefox makes it for a link; not a key pressed, for Chromium counts none.
    after()
      .element()
      .dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-24");
    await expect.element(after()).toHaveFocus();
  });

  test("the first and the last day there is have none before or after", async () => {
    const { router } = await openAppOn(diary(), "/day/9999-12-31");
    await expect.element(before()).toBeVisible();
    await expect.element(after()).not.toBeInTheDocument();
    await openCalendar();
    expect(month()).toBe("9999 年 12 月");
    await expect.element(calendar().getByRole("button", { name: "下個月" })).toBeDisabled();
    await userEvent.keyboard("{ArrowRight}");
    expect(dayWithFocus()).toBe("9999-12-31");
    await userEvent.keyboard("{Escape}");
    await router.navigate({ to: "/day/$day", params: { day: "0000-01-01" } });
    await expect.element(after()).toBeVisible();
    await expect.element(before()).not.toBeInTheDocument();
  });

  test("they stay where they are from day to day, also while the note is read", async () => {
    const long = "一段。\n\n".repeat(100);
    const { vault, hold, heldReads, releaseReads } = withHeldReads(
      diary({ "日記/2026-12-21.md": long, "日記/2026-12-20.md": "短的\n" }),
    );
    const { router } = await openAppOn(vault, "/n/日記/2026-12-22.md");
    await expect.poll(editorText).toBe("昨天的");
    const shown = nav().element();
    const { left, top } = shown.getBoundingClientRect();
    const stays = () => {
      // The very same, or a press on its way would be lost.
      expect(nav().element()).toBe(shown);
      const now = shown.getBoundingClientRect();
      expect([now.left, now.top]).toEqual([left, top]);
    };
    for (const day of ["2026-12-21", "2026-12-20"]) {
      hold();
      await userEvent.click(before());
      await expect.poll(() => addressOf(router)).toBe(`/n/日記/${day}.md`);
      await expect.poll(heldReads).toBeGreaterThan(0);
      expect(editorText()).toBeUndefined();
      await expect.element(page.getByRole("heading", { level: 1 })).toHaveTextContent(day);
      stays();
      releaseReads();
      await expect.poll(editorText).toBeDefined();
      stays();
    }
    // To a day with no note as well, and back.
    await userEvent.click(before());
    await ready();
    stays();
    await userEvent.click(after());
    await expect.poll(editorText).toBe("短的");
    stays();
  });

  test("a note with a scrollbar has its column where one without has it", async () => {
    await openAppOn(diary(), DAY);
    await ready();
    // The tests' browser draws no scrollbar that takes room.
    expect(getComputedStyle(pageScroller()).scrollbarGutter).toBe("stable");
  });

  test("are not on a daily note that cannot be found", async () => {
    await openAppOn(diary(), "/n/日記/2026-12-19.md");
    await expect.element(page.getByRole("heading", { name: "找不到筆記" })).toBeVisible();
    await expect.element(nav()).not.toBeInTheDocument();
  });

  test("they stand beside the name, and do not move the text", async () => {
    const { vault, clock } = await openAppOn(diary(), DAY);
    await ready();
    const name = page.getByRole("heading", { level: 1 }).element().getBoundingClientRect();
    const buttons = nav().element().getBoundingClientRect();
    expect(buttons.left).toBeGreaterThan(name.right);
    expect((buttons.top + buttons.bottom) / 2).toBeCloseTo((name.top + name.bottom) / 2, 0);
    const { top } = editor().getBoundingClientRect();
    await typeOn("早");
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早");
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeVisible();
    expect(editor().getBoundingClientRect().top).toBe(top);
  });
});

describe("the calendar", () => {
  test("opens at the month being looked at, weeks from Sunday, and says what each day is", async () => {
    await openAppOn(
      diary({ "日記/2026/2026-11/2026-11-30.md": "", "日記本/2026-12-21.md": "" }),
      "/n/日記/2026-12-22.md",
    );
    await openCalendar();
    expect(month()).toBe("2026 年 12 月");
    expect(textsOf(".calendar th")).toEqual(["日", "一", "二", "三", "四", "五", "六"]);
    const days = daysThat("");
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-11-29", "2027-01-02", 35]);
    expect(daysThat("[data-has-note]")).toEqual(["2026-11-30", "2026-12-22"]);
    expect(daysThat("[aria-current=date]")).toEqual(["2026-12-23"]);
    expect(daysThat("[data-shown]")).toEqual(["2026-12-22"]);
    expect(daysThat("[data-outside]")).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2027-01-01",
      "2027-01-02",
    ]);
    await expect
      .element(dayIn("2026 年 12 月 22 日"))
      .toHaveAccessibleName("2026 年 12 月 22 日 週二，有筆記");
    await expect
      .element(dayIn("2026 年 12 月 23 日"))
      .toHaveAccessibleName("2026 年 12 月 23 日 週三，沒有筆記");
    await expect
      .element(calendar().getByRole("gridcell", { selected: true }))
      .toHaveTextContent("22");
  });

  test("a day chosen opens, one of the month before too, and the calendar closes", async () => {
    const { vault, router } = await openAppOn(diary(), DAY);
    const files = await filesOf(vault);
    await openCalendar();
    await userEvent.click(dayIn("2026 年 12 月 22 日"));
    await expect.poll(editorText).toBe("昨天的");
    await expect.element(calendar()).not.toBeInTheDocument();
    await openCalendar();
    await userEvent.click(dayIn("2026 年 11 月 30 日"));
    await expect.poll(() => addressOf(router)).toBe("/day/2026-11-30");
    await openCalendar();
    expect(month()).toBe("2026 年 11 月");
    expect(await filesOf(vault)).toEqual(files);
  });

  test("the day looked at, chosen, only closes it: what is being written stays", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("寫到一半");
    const written = editor();
    await openCalendar();
    await userEvent.click(dayIn("2026 年 12 月 23 日"));
    await expect.element(calendar()).not.toBeInTheDocument();
    await expect.element(calendarButton()).toHaveFocus();
    expect(editor()).toBe(written);
    expect(addressOf(router)).toBe(DAY);
  });

  test("stays open as the note is made under it", async () => {
    const { vault, clock } = await openAppOn(diary(), DAY);
    await ready();
    await typeOn("早");
    await openCalendar();
    clock.advance(1000);
    await expect.poll(() => vault.textOf(NOTE)).toBe("早");
    await expect.element(page.getByRole("textbox", { name: "筆記名稱" })).toBeInTheDocument();
    await expect.element(calendar()).toBeVisible();
    // Its dot comes with the note.
    await expect.poll(() => daysThat("[data-has-note]")).toEqual(["2026-12-22", "2026-12-23"]);
  });

  test("closes as another day opens under it", async () => {
    const { router } = await openAppOn(diary(), "/n/日記/2026-12-22.md");
    await expect.poll(editorText).toBe("昨天的");
    await userEvent.click(after());
    await ready();
    await openCalendar();
    router.history.back();
    await expect.poll(editorText).toBe("昨天的");
    await expect.element(calendar()).not.toBeInTheDocument();
  });

  test("the months before and after, over a year's end", async () => {
    await openAppOn(diary(), DAY);
    await openCalendar();
    await userEvent.click(calendar().getByRole("button", { name: "下個月" }));
    expect(month()).toBe("2027 年 1 月");
    // The focus stays, to press it again.
    await expect.element(calendar().getByRole("button", { name: "下個月" })).toHaveFocus();
    await userEvent.click(calendar().getByRole("button", { name: "上個月" }));
    await userEvent.click(calendar().getByRole("button", { name: "上個月" }));
    expect(month()).toBe("2026 年 11 月");
  });

  test("the keys move from day to day, over the months; Enter opens the one they came to", async () => {
    const { router } = await openAppOn(diary(), DAY);
    await ready();
    calendarButton().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(dayWithFocus).toBe("2026-12-23");
    // One stop for Tab.
    expect(daysThat("[tabindex='0']")).toEqual(["2026-12-23"]);
    for (const [key, day] of [
      ["ArrowRight", "2026-12-24"],
      ["ArrowDown", "2026-12-31"],
      ["ArrowRight", "2027-01-01"],
      ["ArrowUp", "2026-12-25"],
      ["ArrowLeft", "2026-12-24"],
      ["Home", "2026-12-20"],
      ["End", "2026-12-26"],
      ["PageUp", "2026-11-26"],
      ["PageDown", "2026-12-26"],
    ]) {
      await userEvent.keyboard(`{${key}}`);
      expect(dayWithFocus()).toBe(day);
      expect(daysThat("[tabindex='0']")).toEqual([day]);
    }
    expect(month()).toBe("2026 年 12 月");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => addressOf(router)).toBe("/day/2026-12-26");
    await expect.element(calendar()).not.toBeInTheDocument();
    await expect.element(calendarButton()).toHaveFocus();
  });

  test("from Monday where that is set, Home and End go to the ends of the row on screen", async () => {
    await openAppOn(
      diary({ [SETTINGS]: settings({ folder: "日記" }, { weekStartsOn: "monday" }) }),
      "/day/2026-12-27",
    );
    await ready();
    calendarButton().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(dayWithFocus).toBe("2026-12-27");
    expect(textsOf(".calendar th")).toEqual(["一", "二", "三", "四", "五", "六", "日"]);
    const days = daysThat("");
    expect([days[0], days.at(-1), days.length]).toEqual(["2026-11-30", "2027-01-03", 35]);
    await userEvent.keyboard("{Home}");
    expect(dayWithFocus()).toBe("2026-12-21");
    await userEvent.keyboard("{End}");
    expect(dayWithFocus()).toBe("2026-12-27");
  });

  test("weeks set to start on Monday while it is open, the focus stays on the day", async () => {
    const { vault } = await openAppOn(diary(), DAY);
    await ready();
    calendarButton().element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(dayWithFocus).toBe("2026-12-23");
    vault.writeOutside(SETTINGS, settings({ folder: "日記" }, { weekStartsOn: "monday" }));
    comeBack();
    await expect.poll(() => textsOf(".calendar th")[0]).toBe("一");
    expect(dayWithFocus()).toBe("2026-12-23");
    await userEvent.keyboard("{End}");
    expect(dayWithFocus()).toBe("2026-12-27");
  });

  test("Esc and a press outside close it, the focus back on the button", async () => {
    await openAppOn(diary(), DAY);
    await ready();
    await openCalendar();
    await userEvent.keyboard("{ArrowLeft}{Escape}");
    await expect.element(calendar()).not.toBeInTheDocument();
    await expect.element(calendarButton()).toHaveFocus();
    await openCalendar();
    await mouse.click(1270, 790);
    await expect.element(calendar()).not.toBeInTheDocument();
    await expect.element(calendarButton()).toHaveFocus();
    // The button closes it as well.
    await openCalendar();
    await userEvent.click(calendarButton());
    await expect.element(calendar()).not.toBeInTheDocument();
    await expect.element(calendarButton()).toHaveFocus();
  });

  test("reads no note for its dots, and has a new one once the vault is listed", async () => {
    const { vault } = await openAppOn(diary(), DAY);
    await ready();
    const read = vi.spyOn(vault, "readNote");
    await openCalendar();
    expect(daysThat("[data-has-note]")).toEqual(["2026-12-22"]);
    expect(read).not.toHaveBeenCalled();
    vault.writeOutside("日記/別的/2026-12-10.md", "");
    comeBack();
    await expect.poll(() => daysThat("[data-has-note]")).toEqual(["2026-12-10", "2026-12-22"]);
  });

  test("while where the notes are is not known, a day does not say it has none", async () => {
    await openAppOn(diary({ [SETTINGS]: "不是 JSON" }), DAY);
    await openCalendar();
    await expect
      .element(dayIn("2026 年 12 月 22 日"))
      .toHaveAccessibleName("2026 年 12 月 22 日 週二");
  });

  test("past midnight, today is the new day", async () => {
    const { clock } = await openAppOn(diary(), DAY, new Date(2026, 11, 23, 23, 59, 59));
    await ready();
    await openCalendar();
    clock.advance(2000);
    await expect.poll(() => daysThat("[aria-current=date]")).toEqual(["2026-12-24"]);
    expect(daysThat("[data-shown]")).toEqual(["2026-12-23"]);
  });
});

test("with no folder set, going from day to day works all the same", async () => {
  const { router } = await openAppOn(diary({ [SETTINGS]: settings({}) }), DAY);
  await userEvent.click(before());
  await expect.poll(() => addressOf(router)).toBe("/day/2026-12-22");
  await expect.element(hint()).not.toBeInTheDocument();
});
