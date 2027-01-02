// 連結目錄… and 移到…底下 in the phone layout: each a Bottom Sheet, usable with the keyboard up.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  addressOf,
  canBeTapped,
  emulateTouchScreen,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  showSafeAreas,
  unmountApps,
} from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { SETTINGS } from "./today-testing.ts";

const FOLDER = "專案/書桌";
const README = "專案/陽台種菜/README.md";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const openTasks = async (
  taskFolders: Readonly<Record<string, string>> = { folder: "專案" },
  files: Readonly<Record<string, string>> = {},
) => {
  await mouse.move(0, 0);
  const top = storedTask("陽台種菜", { description: "自己種的菜" });
  const vault = vaultOf({
    [`${FOLDER}/README.md`]: "書桌\n",
    "資料/日照.md": "四個小時\n",
    ...files,
    ".kushi/tasks.json": tasksFileText([
      top,
      storedTask("量長寬", { parent: top.id }),
      storedTask("修理書桌", { folder: FOLDER }),
    ]),
    [SETTINGS]: JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      taskFolders,
    }),
  });
  const app = await openAppOn(vault);
  await expect.poll(taskTitles).toContain("修理書桌");
  return app;
};

const sheet = () => page.getByRole("dialog");
const nameBox = () => sheet().getByRole("textbox", { name: "新目錄的名稱" });
const make = () => sheet().getByRole("button", { name: "建立並連結" });
const back = () => sheet().getByRole("button", { name: "上一步" });
const filter = () => sheet().getByRole("combobox");
const taskRow = (title: string) => page.getByRole("button", { name: new RegExp(`^${title}`) });
const heading = (name: string) => page.getByRole("heading", { name, level: 1 });
/** Has ⋯ on the page of `title` do `action`. */
const choose = async (title: string, action: string) => {
  await userEvent.click(taskRow(title));
  await expect.element(heading(title)).toBeVisible();
  await userEvent.click(page.getByRole("button", { name: "更多" }));
  await userEvent.click(page.getByRole("menuitem", { name: action }));
};
const openLink = async () => {
  await choose("陽台種菜", "連結目錄…");
  await expect.element(filter()).toHaveFocus();
};
/** To the second step, 建立新的目錄…. */
const openNew = async () => {
  await openLink();
  await userEvent.click(sheet().getByRole("option", { name: "建立新的目錄…" }));
  await expect.element(nameBox()).toBeVisible();
};

describe("連結目錄…", () => {
  test("makes the folder from its sheet and opens the main note, whose back is the task page", async () => {
    const { vault, router } = await openTasks();
    await openNew();
    await expect.element(sheet()).toHaveClass("bottom-sheet");
    await expect.element(sheet().getByText("為「陽台種菜」建立新的目錄")).toBeVisible();
    // The name is ready: no keyboard until it is tapped.
    await expect.element(nameBox()).toHaveValue("陽台種菜");
    await expect.element(nameBox()).not.toHaveFocus();
    await userEvent.click(make());
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
    expect(vault.textOf(README)).toBe("自己種的菜\n");
    router.history.back();
    await expect.poll(() => addressOf(router)).toBe("/tasks");
    await userEvent.click(taskRow("陽台種菜"));
    await expect.poll(() => addressOf(router)).toBe(`/n/${README}`);
  });

  test("the system's back goes one step back at a time, then closes the first", async () => {
    const { router } = await openTasks();
    await openNew();
    await userEvent.fill(nameBox(), "菜園");
    await userEvent.click(sheet().getByRole("button", { name: /^建立在哪個目錄裡/ }));
    await expect.element(filter()).toBeVisible();
    router.history.back();
    await expect.element(nameBox()).toHaveValue("菜園");
    router.history.back();
    await expect.element(filter()).toHaveFocus();
    await expect.element(sheet()).toHaveClass("bottom-sheet");
    router.history.back();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(heading("陽台種菜")).toBeVisible();
    expect(addressOf(router)).toMatch(/^\/tasks\/t-/);
  });

  test("a folder of another task says whose it is; one with no main note is linked and gets one", async () => {
    const { vault, router } = await openTasks();
    await openLink();
    await userEvent.click(sheet().getByRole("option", { name: /^專案\/書桌/ }), { force: true });
    await expect.element(sheet().getByText("「修理書桌」已經連結這個目錄。")).toBeVisible();
    await userEvent.click(sheet().getByRole("option", { name: "資料" }));
    await expect.poll(() => addressOf(router)).toBe("/n/資料/README.md");
    expect(vault.textOf("資料/README.md")).toBe("自己種的菜\n");
    expect(vault.textOf("資料/日照.md")).toBe("四個小時\n");
  });

  test("the window crossing 720px, what is typed to find a folder goes on", async () => {
    await openTasks();
    await openLink();
    await userEvent.keyboard("資");
    await showOnComputer();
    await expect.element(sheet()).toHaveClass("dialog");
    await expect.element(filter()).toHaveFocus();
    await userEvent.keyboard("料");
    await expect.element(filter()).toHaveValue("資料");
    await showOnPhone();
    await expect.element(sheet()).toHaveClass("bottom-sheet");
    await expect.element(filter()).toHaveValue("資料");
    await expect
      .element(sheet().getByRole("option", { selected: true }))
      .toHaveAccessibleName("資料");
  });

  test("what choosing a folder does is in sight however far the list is scrolled", async () => {
    await showOnPhone(390, 420);
    await openTasks(
      {},
      Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`目錄${i}/a.md`, ""])),
    );
    await openLink();
    const last = sheet().getByRole("option", { name: "資料" });
    last.element().scrollIntoView({ block: "end" });
    await expect.poll(() => canBeTapped(last.element())).toBe(true);
    expect(
      canBeTapped(
        sheet()
          .getByText(/^已有的目錄：/)
          .element(),
      ),
    ).toBe(true);
    expect(canBeTapped(filter().element())).toBe(true);
  });

  test("the window crossing 720px, the name half typed goes on, and back", async () => {
    await openTasks();
    await openNew();
    await userEvent.click(nameBox());
    await userEvent.keyboard("{End}計");
    await showOnComputer();
    await expect.element(sheet()).toHaveClass("dialog");
    await expect.element(nameBox()).toHaveValue("陽台種菜計");
    await expect.element(nameBox()).toHaveFocus();
    await userEvent.keyboard("畫");
    await showOnPhone();
    await expect.element(sheet()).toHaveClass("bottom-sheet");
    await expect.element(nameBox()).toHaveValue("陽台種菜計畫");
    await expect.element(nameBox()).toHaveFocus();
    await userEvent.keyboard("二");
    await expect.element(nameBox()).toHaveValue("陽台種菜計畫二");
  });

  test.each([
    ["only what can be seen gets smaller", 390, () => showKeyboard(420, 60)],
    ["the window itself does", 320, () => showOnPhone(320, 300)],
  ])("with the keyboard up (%s), the name and the buttons can be tapped", async (_, width, up) => {
    await showOnPhone(width, 640);
    showSafeAreas({ top: 47, bottom: 34 });
    await openTasks({});
    await openNew();
    await userEvent.click(nameBox());
    await up();
    await expect.poll(() => canBeTapped(nameBox().element())).toBe(true);
    for (const button of [make(), back()]) {
      button.element().scrollIntoView({ block: "nearest" });
      expect(
        document.elementFromPoint(width / 2, button.element().getBoundingClientRect().top + 8),
      ).not.toBeNull();
      const { top, bottom } = button.element().getBoundingClientRect();
      const visible = window.visualViewport;
      expect(top).toBeGreaterThanOrEqual(visible?.offsetTop ?? 0);
      expect(bottom).toBeLessThanOrEqual((visible?.offsetTop ?? 0) + (visible?.height ?? 0));
    }
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
  });

  test.runIf(inChromium)("all there is to tap is at least 44px, what is typed 16px", async () => {
    await emulateTouchScreen();
    await openTasks();
    await openNew();
    const all = Array.from(document.querySelectorAll("dialog[open] :is(button, input)"));
    expect(all.length).toBe(4);
    for (const element of all) {
      const { width, height } = element.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    expect(Number.parseFloat(getComputedStyle(nameBox().element()).fontSize)).toBe(16);
  });
});

describe("移到…底下", () => {
  test("from a subtask on its page: chosen in a sheet, then said on the page", async () => {
    const { vault, clock } = await openTasks();
    await userEvent.click(taskRow("陽台種菜"));
    await expect.element(heading("陽台種菜")).toBeVisible();
    await choose("量長寬", "移到…底下");
    await expect.element(filter()).toHaveFocus();
    await expect.element(sheet()).toHaveClass("bottom-sheet");
    await userEvent.keyboard("修理");
    await userEvent.click(sheet().getByRole("option", { name: /^修理書桌/ }));
    await expect.element(page.getByText("已把「量長寬」移到「修理書桌」底下")).toBeVisible();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "屬於「修理書桌」，打開" }))
      .toBeVisible();
    clock.advance(1000);
    const of = (title: string) => storedFile(vault).tasks.find((task) => task.title === title);
    await expect.poll(() => of("量長寬")?.parent).toBe(of("修理書桌")?.id);
  });

  test("the system's back changes nothing, and is back on the page", async () => {
    const { router } = await openTasks();
    await choose("陽台種菜", "移到…底下");
    await expect.element(filter()).toHaveFocus();
    router.history.back();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(heading("陽台種菜")).toBeVisible();
    expect(addressOf(router)).toMatch(/^\/tasks\/t-/);
  });
});
