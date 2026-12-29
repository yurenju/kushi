// A task dragged to another day with the real mouse (改期, docs/design-system.md): in 一週 and 一個月, and from another pane (窗格).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { clickBeside, shown } from "./panes-testing.ts";
import {
  emulateTouchScreen,
  showOnComputer,
  showOnPhone,
  touchDrag,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedTask,
  type StoredTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { entry, SETTINGS, settings } from "./today-testing.ts";

const TASKS = ".kushi/tasks.json";

beforeEach(() => page.viewport(1280, 800));
afterEach(async () => {
  unmountApps();
  vi.restoreAllMocks();
  await showOnComputer();
});

const plan = (): readonly StoredTask[] => [
  storedTask("打包", { day: "2026-12-23" }),
  storedTask("買票", { day: "2026-12-23", status: "done" }),
  storedTask("退票", { day: "2026-12-23", status: "cancelled" }),
  storedTask("讀書"),
];
const open = async (path: string, tasks: readonly StoredTask[] = plan()) => {
  await mouse.move(0, 0);
  const app = await openAppOn(
    vaultOf({
      [TASKS]: tasksFileText(tasks),
      [SETTINGS]: settings(),
      "日記/2026-12-23.md": "早\n",
    }),
    path,
  );
  await expect.poll(() => titlesIn("[data-takes-tasks]")).toContain("打包");
  return app;
};

const titlesIn = (selector: string): readonly string[] =>
  Array.from(document.querySelectorAll(`${selector} .task-title`), (title) => title.textContent);
/** What shows `day` in 一週 or 一個月. */
const cell = (day: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-takes-tasks="${day}"]`) ?? panic(`no ${day}`);
const on = (day: string) => titlesIn(`[data-takes-tasks="${day}"]`);
const middleOf = (element: Element) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2 };
};
/** Near the start of what has the title: the titles are as wide as their row. */
const titleOf = (title: string, within = "[data-takes-tasks]") => {
  const found = Array.from(document.querySelectorAll(`${within} .task-title`)).find(
    (one) => one.textContent === title,
  );
  const { left, top, height } = (found ?? panic(`no ${title}`)).getBoundingClientRect();
  return { x: left + 8, y: top + height / 2 };
};
const taking = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>("[data-taking]"),
    (element) => element.dataset["takesTasks"],
  );
const carried = () => document.querySelector(".task-carried")?.textContent;
const nothingLeft = () => {
  expect(taking()).toEqual([]);
  expect(carried()).toBeUndefined();
  expect(document.documentElement.dataset["carrying"]).toBeUndefined();
};

describe.each([
  ["the columns of 一週", "/week/2026-12-23", 1280],
  ["the days of 一週 one under the other", "/week/2026-12-23", 960],
  ["一個月", "/month/2026-12", 1280],
])("in %s", (_, path, width) => {
  beforeEach(() => page.viewport(width, 800));

  test("goes to the day it is let go on, which is marked on the way, as its menu of days would have it", async () => {
    const { vault, router, clock } = await open(path);
    await mouse.drag(titleOf("打包"), middleOf(cell("2026-12-24")), {
      before: () => {
        expect(taking()).toEqual(["2026-12-24"]);
        expect(carried()).toBe("打包");
      },
    });
    expect(on("2026-12-24")).toEqual(["打包"]);
    expect(on("2026-12-23")).not.toContain("打包");
    nothingLeft();
    // Not a click on it, too.
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(router.state.location.pathname).toBe(path);
    // The keys go on from the task.
    expect(document.activeElement?.textContent).toBe("打包");
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "打包")).toEqual([{ day: "2026-12-24" }]);
    // The next click is one.
    await mouse.click(titleOf("打包").x, titleOf("打包").y);
    await expect.element(page.getByRole("dialog")).toBeVisible();
  });

  test("on its own day, off the days or called off, it stays", async () => {
    const { vault, clock } = await open(path);
    const own = middleOf(cell("2026-12-23"));
    await mouse.drag(titleOf("打包"), own, {
      via: [middleOf(cell("2026-12-24"))],
      before: () => expect(taking()).toEqual([]),
    });
    nothingLeft();
    await mouse.drag(titleOf("打包"), middleOf(entry().element()), {
      via: [middleOf(cell("2026-12-24"))],
      before: () => expect(taking()).toEqual([]),
    });
    nothingLeft();
    await mouse.drag(titleOf("打包"), middleOf(cell("2026-12-24")), {
      before: async () => {
        await userEvent.keyboard("{Escape}");
        nothingLeft();
      },
    });
    nothingLeft();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(on("2026-12-23")).toContain("打包");
    clock.advance(1000);
    expect(changesOf(vault, "打包")).toEqual([]);
  });

  test("not one that is done or cancelled", async () => {
    await open(path);
    for (const title of ["買票", "退票"]) {
      await mouse.drag(titleOf(title), middleOf(cell("2026-12-24")), {
        before: () => expect(carried()).toBeUndefined(),
      });
    }
    expect(on("2026-12-24")).toEqual([]);
  });
});

test("dragged by its box, it is not done; a click on that with the mouse a little off is", async () => {
  await open("/week/2026-12-23");
  const box = () => page.getByRole("checkbox", { name: "打包" });
  await mouse.drag(middleOf(box().element()), middleOf(cell("2026-12-25")));
  expect(on("2026-12-25")).toEqual(["打包"]);
  await expect.element(box()).not.toBeChecked();
  const { x, y } = middleOf(box().element());
  await mouse.drag({ x, y }, { x: x + 2, y: y + 2 });
  await expect.element(box()).toBeChecked();
});

test("while tasks cannot be changed, it is not dragged", async () => {
  await openAppOn(
    vaultOf({ [TASKS]: JSON.stringify({ version: 2, tasks: plan() }) }),
    "/week/2026-12-23",
  );
  await expect.poll(() => on("2026-12-23")).toContain("打包");
  await mouse.drag(titleOf("打包"), middleOf(cell("2026-12-24")), {
    before: () => expect(carried()).toBeUndefined(),
  });
  expect(on("2026-12-24")).toEqual([]);
});

test("done on the way, by a key say, it goes nowhere", async () => {
  await open("/week/2026-12-23");
  const box = page.getByRole("checkbox", { name: "打包" });
  await mouse.drag(titleOf("打包"), middleOf(cell("2026-12-24")), {
    before: async () => {
      box.element().focus();
      await userEvent.keyboard(" ");
      await expect.element(box).toBeChecked();
    },
  });
  nothingLeft();
  expect(on("2026-12-24")).toEqual([]);
});

test.skipIf(!inChromium)("with a finger, the days scroll and no task goes along", async () => {
  await page.viewport(960, 500);
  await emulateTouchScreen();
  await open("/week/2026-12-23", [storedTask("打包", { day: "2026-12-20" })]);
  const from = titleOf("打包");
  await touchDrag(from, { x: from.x, y: from.y - 200 });
  await expect
    .poll(() => Math.max(...Array.from(document.querySelectorAll("*"), (one) => one.scrollTop)))
    .toBeGreaterThan(0);
  nothingLeft();
  expect(on("2026-12-20")).toContain("打包");
});

test("not in the phone layout", async () => {
  await showOnPhone();
  await openAppOn(vaultOf({ [TASKS]: tasksFileText(plan()) }), "/week/2026-12-23");
  await expect.poll(() => on("2026-12-23")).toContain("打包");
  await mouse.drag(titleOf("打包"), middleOf(cell("2026-12-24")), {
    before: () => expect(carried()).toBeUndefined(),
  });
  expect(on("2026-12-24")).toEqual([]);
});

describe("from the pane beside", () => {
  beforeEach(() => page.viewport(1900, 800));

  test.each([
    ["一週", "/week/2026-12-23"],
    ["一個月", "/month/2026-12"],
  ])(
    "a task of the list goes to a day of %s, with none before too; both show it",
    async (_, path) => {
      const { vault, clock } = await open(path);
      await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
      await expect.poll(() => titlesIn(".task-group")).toContain("讀書");
      await mouse.drag(titleOf("讀書", ".task-group"), middleOf(cell("2026-12-25")), {
        before: () => expect(taking()).toEqual(["2026-12-25"]),
      });
      nothingLeft();
      // Not opened in its place either.
      expect(document.querySelector("[data-expanded]")).toBeNull();
      expect(on("2026-12-25")).toEqual(["讀書"]);
      const row = () =>
        Array.from(document.querySelectorAll(".task-group .task-row")).find((one) =>
          one.textContent.includes("讀書"),
        );
      expect(row()?.textContent).toMatch(/週五|12\/25/u);
      clock.advance(1000);
      await expect.poll(() => changesOf(vault, "讀書")).toEqual([{ day: "2026-12-25" }]);
    },
  );

  test("another half typed in the list is kept and closed", async () => {
    const { vault, clock } = await open("/week/2026-12-23");
    await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => titlesIn(".task-group")).toContain("讀書");
    await mouse.click(titleOf("讀書", ".task-group").x, titleOf("讀書", ".task-group").y);
    await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
    await userEvent.keyboard("兩本");
    await mouse.drag(titleOf("打包", ".task-group"), middleOf(cell("2026-12-25")));
    await expect.poll(() => document.querySelector("[data-expanded]")).toBeNull();
    expect(on("2026-12-25")).toEqual(["打包"]);
    expect(titlesIn(".task-group")).toContain("讀書兩本");
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "讀書")).toEqual([{ title: "讀書兩本" }]);
  });

  test("held near the bottom, the days scroll on to the one out of sight", async () => {
    await page.viewport(1500, 500);
    await open("/week/2026-12-23");
    await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => titlesIn(".task-group")).toContain("讀書");
    const { left } = cell("2026-12-23").getBoundingClientRect();
    expect(cell("2026-12-26").getBoundingClientRect().top).toBeGreaterThan(innerHeight);
    await mouse.drag(
      titleOf("打包", ".task-group"),
      { x: left + 60, y: innerHeight - 10 },
      { before: () => expect.poll(taking).toEqual(["2026-12-26"]) },
    );
    expect(on("2026-12-26")).toEqual(["打包"]);
  });

  test("a task of a daily note leaves it", async () => {
    await open("/week/2026-12-23");
    await clickBeside(entry());
    await expect.poll(shown).toEqual(["一週", "「2026-12-23」"]);
    await expect.poll(() => titlesIn(".daily-tasks")).toContain("打包");
    await mouse.drag(titleOf("打包", ".daily-tasks"), middleOf(cell("2026-12-26")));
    expect(on("2026-12-26")).toEqual(["打包"]);
    expect(titlesIn(".daily-tasks")).not.toContain("打包");
  });

  test("in the row being edited, what is typed is selected as ever", async () => {
    await open("/week/2026-12-23");
    await clickBeside(page.getByRole("link", { name: "任務", exact: true }));
    await expect.poll(() => titlesIn(".task-group")).toContain("讀書");
    const { x, y } = titleOf("讀書", ".task-group");
    await mouse.click(x, y);
    const box = page.getByRole("textbox", { name: "任務的標題" });
    await expect.element(box).toHaveFocus();
    const { left, top, height } = box.element().getBoundingClientRect();
    const line = top + height / 2;
    await mouse.drag(
      { x: left + 60, y: line },
      { x: left - 6, y: line },
      {
        before: () => expect(carried()).toBeUndefined(),
      },
    );
    const element = box.element();
    expect(element).toMatchObject({ selectionStart: 0, selectionEnd: 2 });
    // Onto a day, it is not the task that goes there.
    await mouse.drag({ x: left + 10, y: line }, middleOf(cell("2026-12-25")));
    expect(on("2026-12-25")).toEqual([]);
  });

  test("a subtask goes by itself", async () => {
    await open("/week/2026-12-23", [
      ...plan(),
      { ...storedTask("去旅行", { day: "2026-12-26" }), id: "trip" },
      { ...storedTask("訂房", { day: "2026-12-26", parent: "trip" }), id: "room" },
    ]);
    await mouse.drag(titleOf("訂房"), middleOf(cell("2026-12-22")));
    expect(on("2026-12-22")).toEqual(["訂房"]);
    expect(on("2026-12-26")).toEqual(["去旅行"]);
  });
});

test("with no day to go to on screen, a press that moves is a click as ever", async () => {
  await openAppOn(vaultOf({ [TASKS]: tasksFileText(plan()) }), "/tasks");
  await expect.poll(() => titlesIn(".task-group")).toContain("讀書");
  const { x, y } = titleOf("讀書", ".task-group");
  await mouse.drag({ x, y }, { x: x + 12, y });
  await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
});
