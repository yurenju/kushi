import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { clickBeside, panes } from "./panes-testing.ts";
import { comeBack, openCommandPalette, textsOf, unmountApps } from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTags,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { SETTINGS, settings } from "./today-testing.ts";

const TASKS = ".kushi/tasks.json";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const openApp = (
  tasks: readonly StoredTask[] = plan(),
  path = "/tasks?view=list",
  files: Readonly<Record<string, string>> = {},
) => openAppOn(vaultOf({ [TASKS]: tasksFileText(tasks), ...files }), path);

const plan = () => {
  const garden = storedTask("陽台種菜 #家裡");
  return [
    storedTask("修腳踏車煞車 #2026-12", { day: "2026-12-23" }),
    storedTask("訂旅館 #旅行 #2026-12", { day: "2026-12-30" }),
    garden,
    storedTask("買土 #2026-12", { parent: garden.id }),
    storedTask("繳水費"),
    storedTask("寫卡片 #2026-12 #舊的", { status: "done" }),
  ];
};
const MONTH = [
  ["今天", "1", "修腳踏車煞車"],
  ["之後", "1", "訂旅館"],
  ["沒排日期", "1", "買土"],
];

const main = () => page.getByRole("main");
const button = () => page.getByRole("button", { name: "篩選標籤", exact: true });
const filterOf = (tag: string) => page.getByRole("button", { name: `${tag}，換一個標籤` });
const clear = () => page.getByRole("button", { name: "顯示全部任務" });
const box = () => page.getByRole("combobox", { name: "搜尋標籤" });
const chip = (tag: string) => page.getByRole("button", { name: `只看 ${tag}`, exact: true });
const input = () => page.getByRole("textbox", { name: "新增任務", exact: true });
const listed = () => textsOf(".tag-search .tag-option");
/** The groups on the page: the name of each, how many are to do, and its tasks. */
const groups = () =>
  Array.from(document.querySelectorAll(".task-group:not(.finished-tasks)"), (group) =>
    Array.from(
      group.querySelectorAll(".task-group-name, .task-group-count, .task-title"),
      (part) => part.textContent,
    ),
  );

describe("篩選標籤", () => {
  test("is searched by typing, and Enter shows that tag's tasks alone, a subtask on no day too", async () => {
    const { router } = await openApp();
    await userEvent.click(button());
    await expect.element(box()).toHaveFocus();
    expect(listed()).toEqual(["#2026-123", "#旅行1", "#家裡1", "#舊的0"]);
    await userEvent.keyboard("沒有");
    await expect.element(page.getByText("沒有這個標籤")).toBeVisible();
    await userEvent.fill(box(), "2026");
    await expect.poll(listed).toEqual(["#2026-123"]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(groups).toEqual(MONTH);
    await expect.element(filterOf("#2026-12")).toHaveFocus();
    expect(filterOf("#2026-12").element().textContent).toBe("#2026-12");
    // It is said once, over the list; the others beside each still are.
    expect(taskTags()).toEqual([["#旅行"]]);
    expect(router.state.location.search).toEqual({ view: "list", tag: "2026-12" });
    await userEvent.click(page.getByRole("button", { name: "已完成" }));
    expect(textsOf(".finished-tasks .task-title")).toEqual(["寫卡片"]);
  });

  test("↑↓ go through the tags; once chosen, another can be, or all are shown again", async () => {
    await openApp();
    await userEvent.click(button());
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await userEvent.click(filterOf("#旅行"));
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{Enter}");
    await expect.element(filterOf("#家裡")).toHaveFocus();
    expect(taskTitles()).toEqual(["陽台種菜"]);
    await userEvent.click(clear());
    await expect.element(button()).toHaveFocus();
    expect(taskTitles()).toEqual(["修腳踏車煞車", "訂旅館", "繳水費", "陽台種菜"]);
  });

  test("Esc and a press outside only close it", async () => {
    await openApp();
    await userEvent.click(button());
    await userEvent.keyboard("家{Escape}");
    await expect.element(box()).not.toBeInTheDocument();
    await expect.element(button()).toHaveFocus();
    await userEvent.click(button());
    await expect.element(box()).toHaveValue("");
    await userEvent.click(page.getByRole("heading", { name: "任務", exact: true }));
    await expect.element(box()).not.toBeInTheDocument();
    expect(taskTitles()).toHaveLength(4);
  });

  test("a new task gets the tag, unless it was typed; the box says so before", async () => {
    const { vault, clock } = await openApp(plan(), "/tasks?view=list&tag=2026-12");
    await expect.element(input()).toHaveAttribute("placeholder", "新增任務，會加上 #2026-12");
    await userEvent.click(input());
    await userEvent.keyboard("買燈泡{Enter}丟紙箱 #2026-12 {Enter}   {Enter}");
    await expect.poll(() => groups().at(-1)).toEqual(["沒排日期", "3", "丟紙箱", "買燈泡", "買土"]);
    clock.advance(1000);
    await expect
      .poll(() =>
        storedFile(vault)
          .tasks.slice(-2)
          .map(({ title }) => title),
      )
      .toEqual(["買燈泡 #2026-12", "丟紙箱 #2026-12"]);
    // Quick add is for any task.
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    const quick = page.getByRole("dialog", { name: "新增任務" }).getByRole("textbox");
    await expect.element(quick).toHaveAttribute("placeholder", "新增任務");
    await userEvent.keyboard("別的{Enter}");
    await userEvent.click(clear());
    await expect.poll(taskTitles).toContain("別的");
    await expect.element(input()).toHaveAttribute("placeholder", "新增任務");
  });

  test("with no task left that has it, it says so", async () => {
    await openApp(plan(), "/tasks?view=list&tag=2027-01");
    await expect.element(page.getByText("沒有標了 #2027-01 的任務")).toBeVisible();
    expect(taskTitles()).toEqual([]);
    await userEvent.click(clear());
    await expect.poll(taskTitles).toHaveLength(4);
  });

  test("what an address has that is no tag filters nothing", async () => {
    await openApp(plan(), `/tasks?view=list&tag=${encodeURIComponent("不是 標籤")}`);
    await expect.poll(taskTitles).toHaveLength(4);
    await expect.element(button()).toBeVisible();
  });

  test("a task above that does not have it opens in the list of all", async () => {
    await openApp(plan(), "/tasks?view=list&tag=2026-12");
    await userEvent.click(page.getByRole("button", { name: "屬於「陽台種菜」，打開" }));
    await expect
      .element(page.getByRole("textbox", { name: "任務的標題" }))
      .toHaveValue("陽台種菜 #家裡");
    await expect.element(button()).toBeVisible();
  });

  test("is kept while 一週 is shown, which it does not change", async () => {
    await openApp(plan(), "/tasks?view=list&tag=旅行");
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await userEvent.click(main().getByRole("button", { name: "一週" }));
    await expect.poll(taskTitles).toEqual(["寫卡片", "修腳踏車煞車"]);
    expect(taskTags()).toEqual([["#2026-12", "#舊的"], ["#2026-12"]]);
    await expect.element(filterOf("#旅行")).not.toBeInTheDocument();
    await userEvent.click(main().getByRole("button", { name: "清單" }));
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    // The command does as the button.
    await openCommandPalette();
    await userEvent.keyboard("一週{Enter}");
    await expect.poll(taskTitles).toEqual(["寫卡片", "修腳踏車煞車"]);
    await userEvent.click(main().getByRole("button", { name: "清單" }));
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
  });
});

describe("a tag beside a task", () => {
  test("filters the list it is in, and does not open the task", async () => {
    await openApp();
    await userEvent.click(chip("#旅行"));
    await expect.poll(taskTitles).toEqual(["訂旅館"]);
    await expect.element(page.getByRole("textbox", { name: "任務的標題" })).not.toBeInTheDocument();
    await expect.element(filterOf("#旅行")).toHaveFocus();
    await userEvent.click(chip("#2026-12"));
    await expect.poll(groups).toEqual(MONTH);
  });

  test("on a subtask in an open task closes that; there it is said of each", async () => {
    const { vault } = await openApp(plan(), "/tasks?view=list&tag=家裡");
    const open = () => userEvent.click(page.getByRole("button", { name: "陽台種菜，修改標題" }));
    await open();
    await expect.element(chip("#2026-12")).toBeVisible();
    await userEvent.click(chip("#2026-12"));
    await expect.poll(groups).toEqual(MONTH);
    // What changes elsewhere shows: nothing is being edited.
    vault.writeOutside(TASKS, tasksFileText([storedTask("新的 #2026-12"), storedTask("別的")]));
    comeBack();
    await expect.poll(taskTitles).toEqual(["新的"]);
  });

  test("with Ctrl+Shift in 一週 opens the list beside, the week as it was", async () => {
    await openApp(plan(), "/tasks?view=week");
    await clickBeside(chip("#2026-12").last());
    await expect.poll(() => panes().length).toBe(2);
    await expect.poll(() => document.querySelectorAll(".week-day").length).toBe(7);
    await expect.element(filterOf("#2026-12")).toBeVisible();
  });

  test.each([
    ["一週", "/tasks?view=week"],
    ["a daily note", "/n/日記/2026-12-23.md"],
  ])("in %s puts the list of its tasks there, and back goes back", async (_, path) => {
    const { router } = await openApp(plan(), path, {
      [SETTINGS]: settings(),
      "日記/2026-12-23.md": "早\n",
    });
    await userEvent.click(chip("#2026-12").first());
    await expect.poll(groups).toEqual(MONTH);
    router.history.back();
    await expect.poll(() => textsOf(".task-group-name")).not.toContain("沒排日期");
    expect(taskTitles()).toContain("修腳踏車煞車");
  });

  test("of a subtask of a project puts the list there, too", async () => {
    const trip = storedTask("去旅行 #旅行", { folder: "旅行" });
    await openApp([trip, storedTask("訂房 #2026-12", { parent: trip.id })], "/n/旅行/README.md", {
      "旅行/README.md": "",
    });
    await userEvent.click(chip("#2026-12"));
    await expect.element(filterOf("#2026-12")).toBeVisible();
    await expect.poll(taskTitles).toEqual(["訂房"]);
  });

  test("with Ctrl+Shift opens it beside; each pane has its own, still there when Kushi opens again", async () => {
    const { vault } = await openApp();
    await clickBeside(chip("#旅行"));
    await expect.poll(() => panes().length).toBe(2);
    const titles = () =>
      panes().map((pane) =>
        Array.from(pane.querySelectorAll(".task-title"), (title) => title.textContent),
      );
    await expect.poll(() => titles()[1]).toEqual(["訂旅館"]);
    expect(titles()[0]).toHaveLength(4);
    const left = page.elementLocator(panes()[0] ?? panic("no pane"));
    await userEvent.click(left.getByRole("button", { name: "只看 #家裡" }));
    await expect.poll(titles).toEqual([["陽台種菜"], ["訂旅館"]]);
    // Closed, and opened again.
    window.dispatchEvent(new Event("pagehide"));
    unmountApps();
    sessionStorage.clear();
    await openAppOn(vault, "/");
    await expect.poll(titles).toEqual([["陽台種菜"], ["訂旅館"]]);
  });
});
