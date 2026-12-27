// How the phone layout sits on the page (MobileShell in docs/design-system.md):
// where its pages start, what is small to look at and large to tap, and that
// it fits a narrow window in every language.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import type { Language } from "@kushi/core/lib/i18n/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { openAppOn, storedTask, tasksFileText, vaultOf } from "./tasks/testing.ts";
import { emulateTouchScreen, showOnComputer, showOnPhone, unmountApps } from "./testing.tsx";

beforeEach(() => showOnPhone(411, 890));
afterEach(unmountApps);

const files = {
  "日記/2026-12-23.md": "早上先把清單列完。\n",
  "專案/台南/想吃的店.md": "豆花。\n",
  "讀書/筆記.md": "一行。\n",
  ".kushi/settings.json": JSON.stringify({
    version: 1,
    changedAt: "2026-12-20T09:00:00.000Z",
    dailyNotes: { folder: "日記" },
  }),
  ".kushi/tasks.json": tasksFileText([
    storedTask("預約牙醫 #2026-12", { day: "2026-12-21" }),
    storedTask("列打包清單 #2026-12", { day: "2026-12-23" }),
    storedTask("還書", { status: "done" }),
  ]),
};

const open = async (path: string, shown: string) => {
  const app = await openAppOn(vaultOf(files), path);
  await expect.poll(() => document.querySelector(shown)).not.toBeNull();
  return app;
};

const first = (selector: string) =>
  document.querySelector(selector) ?? panic(`there is no ${selector}`);

/** Where the text in the first `selector` starts across the window. */
const textStart = (selector: string): number => {
  const range = document.createRange();
  range.selectNodeContents(first(selector));
  return Math.round(range.getBoundingClientRect().left);
};

/** Where the box drawn in the middle of the first task's checkbox starts. */
const boxStart = (): number => {
  const check = first(".task-check");
  const { left, width } = check.getBoundingClientRect();
  const drawn = Number.parseFloat(getComputedStyle(check, "::before").inlineSize);
  return Math.round(left + (width - drawn) / 2);
};

describe("where a page starts", () => {
  test("the list page's chips, headings and notes, 20px in", async () => {
    await open("/", ".note-list-name");
    expect(
      [
        ".vault-menu-name",
        ".filter-chips-path button",
        ".note-list-heading",
        ".note-list-name",
      ].map(textStart),
    ).toEqual([20, 20, 20, 20]);
    expect(first(".filter-chips-subfolders button").getBoundingClientRect().left).toBe(20);
  });

  test("the task page's buttons, groups and boxes, 20px in", async () => {
    await open("/tasks", ".task-check");
    expect(first(".joined-buttons").getBoundingClientRect().left).toBe(20);
    expect([textStart(".task-group-name"), boxStart()]).toEqual([20, 20]);
    // The other end of the row.
    expect(first(".tag-filter-button, .tag-filter button").getBoundingClientRect().right).toBe(
      411 - 20 + 12,
    );
  });

  test("the settings' names and boxes, 20px in", async () => {
    await open("/settings", ".settings-box");
    expect([textStart(".settings-page h2"), textStart(".settings-page h3")]).toEqual([20, 20]);
    const { left, right } = first(".settings-box").getBoundingClientRect();
    expect([left, right]).toEqual([20, 411 - 20]);
  });

  test("a daily note's tasks, where its text does", async () => {
    await open("/n/日記/2026-12-23.md", ".task-check");
    await expect.poll(() => document.querySelector(".kushi-line")).not.toBeNull();
    const text = textStart(".kushi-line");
    expect(text).toBe(24);
    expect([textStart(".task-group-name"), boxStart()]).toEqual([text, text]);
    // ＋ is in the middle of the boxes' column, whose box is 18px wide.
    const plus = first(".task-add-row svg").getBoundingClientRect();
    expect((plus.left + plus.right) / 2).toBe(text + 9);
  });
});

/** How tall what is drawn behind the name of `button` is. */
const drawnHeight = (button: Element): number =>
  Number.parseFloat(getComputedStyle(button, "::before").blockSize);

/** Each at least 44px to a finger, none over another. */
const expectApart = (buttons: readonly Element[]) => {
  const boxes = buttons.map((button) => button.getBoundingClientRect());
  for (const [index, box] of boxes.entries()) {
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    for (const other of boxes.slice(index + 1)) {
      const across = Math.min(box.right, other.right) - Math.max(box.left, other.left);
      const down = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
      expect(Math.min(across, down)).toBeLessThanOrEqual(0);
    }
  }
};

describe.runIf(inChromium)("small to look at, large to tap", () => {
  test("清單｜一週", async () => {
    await emulateTouchScreen();
    await open("/tasks", ".joined-buttons");
    const buttons = Array.from(document.querySelectorAll(".joined-buttons button"));
    expectApart(buttons);
    expect(Number.parseFloat(getComputedStyle(first(".joined-buttons"), "::before").height)).toBe(
      34,
    );
  });

  test("the days of a new task, also when they take two lines", async () => {
    await showOnPhone(320, 640);
    await emulateTouchScreen();
    await showIn("en");
    await open("/tasks", ".add-button");
    await userEvent.click(first(".add-button"));
    await expect.poll(() => document.querySelector(".day-chip")).not.toBeNull();
    const chips = Array.from(document.querySelectorAll(".day-chip"));
    expect(new Set(chips.map((chip) => chip.getBoundingClientRect().top)).size).toBeGreaterThan(1);
    expectApart(chips);
    expect(chips.map(drawnHeight)).toEqual(chips.map(() => 34));
    // The box over them and the button under them keep all of theirs.
    expectApart([...chips, first(".new-task-box"), first(".add-task-button")]);
  });

  test("the folders of the note list", async () => {
    await emulateTouchScreen();
    await open("/", ".filter-chips-subfolders button");
    const chips = Array.from(document.querySelectorAll(".filter-chips-subfolders button"));
    expectApart([...chips, first(".filter-chips-path button"), first(".note-list-row")]);
    expect(chips.map(drawnHeight)).toEqual(chips.map(() => 32));
  });
});

test.runIf(inChromium)("tags on two lines, on a tablet, are pressed each on its own", async () => {
  await showOnComputer();
  await emulateTouchScreen();
  const tags = Array.from({ length: 12 }, (_, index) => `#標籤名稱${index + 1}`).join(" ");
  await openAppOn(
    vaultOf({ ".kushi/tasks.json": tasksFileText([storedTask(`還書 ${tags}`)]) }),
    "/tasks",
  );
  await expect.poll(() => document.querySelectorAll("button.task-tag").length).toBe(12);
  const buttons = Array.from(document.querySelectorAll("button.task-tag"));
  const boxes = buttons.map((button) => button.getBoundingClientRect());
  expect(new Set(boxes.map(({ top }) => top)).size).toBeGreaterThan(1);
  for (const [index, { left, top, width, height }] of boxes.entries()) {
    for (const from of [-21, 21]) {
      const hit = document.elementFromPoint(left + width / 2, top + height / 2 + from);
      expect(buttons[index]?.contains(hit)).toBe(true);
    }
  }
});

describe("nothing scrolls sideways", () => {
  const pages = [
    ["/", ".note-list-name"],
    ["/tasks", ".task-check"],
    ["/tasks?view=week", ".week-day"],
    ["/tasks?tag=2026-12", ".task-check"],
    ["/settings", ".settings-box"],
    ["/n/日記/2026-12-23.md", ".task-check"],
  ] as const;
  const languages: readonly Language[] = ["en", "zh-Hant", "ja"];

  test.each(languages.flatMap((language) => [411, 320].map((width) => [language, width] as const)))(
    "in %s, %ipx wide",
    async (language, width) => {
      await showOnPhone(width, 640);
      if (inChromium) await emulateTouchScreen();
      await showIn(language);
      for (const [path, shown] of pages) {
        await open(path, shown);
        expect([path, document.documentElement.scrollWidth]).toEqual([path, width]);
        for (const button of document.querySelectorAll(
          ".task-page-head button, .week-head button",
        )) {
          expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(width);
        }
        unmountApps();
      }
    },
  );
});
