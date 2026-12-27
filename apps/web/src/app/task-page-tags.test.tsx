// The tags (標籤) of a task at the top of 任務內頁 and 專案畫面: shown under its day, and put on and taken off there.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { showIn } from "../lib/i18n/testing.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  comeBack,
  emulateTouchScreen,
  showOnComputer,
  showOnPhone,
  textsOf,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTags,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { commit, compose } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const README = "旅行/README.md";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const TICKET = "買票 #2026-09 #2026-12";
const plan = (title = TICKET): readonly StoredTask[] => [
  { ...storedTask(title, { day: "2026-12-23" }), id: "ticket" },
  storedTask("訂旅館 #2026-12 #重要"),
  storedTask("打包 #2026-12"),
  storedTask("整理照片 #舊的", { status: "done" }),
];
const open = async (path: string, tasks: readonly StoredTask[] = plan(), more = {}) => {
  // Where another test left it, it could be over a row.
  await mouse.move(0, 0);
  return openAppOn(vaultOf({ [TASKS]: tasksFileText(tasks, more), [README]: "先訂旅館\n" }), path);
};
const openTicket = (title?: string) => open("/tasks/ticket", plan(title));
/** On a page of its own with its main note, in either layout. */
const openProject = (title = "去旅行 #2026-09") =>
  open(`/n/${README}`, [storedTask(title, { folder: "旅行" }), ...plan()]);

const line = () => page.getByRole("button", { name: /改標籤$|^加上標籤$/u });
const lineTags = () => textsOf(".task-tags-line .task-tag");
const heading = (name: string) => page.getByRole("heading", { name, level: 1 });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const editTitle = (name: string) =>
  userEvent.click(heading(name).getByRole("button", { name, exact: true }));
const panel = () => page.getByRole("dialog", { name: "改標籤" });
const search = () => panel().getByRole("combobox", { name: "找標籤或新增" });
const option = (name: string | RegExp) => panel().getByRole("option", { name });
/** The rows of the panel as they show: each its text, those the task has with ✓ before it. */
const rows = () =>
  Array.from(
    document.querySelectorAll(".tag-picker [role=option]"),
    (row) => `${row.getAttribute("aria-selected") === "true" ? "✓" : ""}${row.textContent}`,
  );
const titleIn = (vault: MemoryVault, id = "ticket") =>
  storedFile(vault).tasks.find((task) => task.id === id)?.title;

describe("on a task's page on a phone", () => {
  beforeEach(() => showOnPhone());

  test("the tags are under the day, in line with the title, and say what a tap does", async () => {
    await openTicket();
    await expect.element(line()).toHaveAccessibleName("#2026-09 #2026-12，改標籤");
    expect(lineTags()).toEqual(["#2026-09", "#2026-12"]);
    const boxOf = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect() ?? panic(`no ${selector}`);
    expect(boxOf(".task-tags-line").top).toBeGreaterThanOrEqual(boxOf(".task-date").bottom - 4);
    expect(boxOf(".task-tags-line .task-tag").left).toBeCloseTo(boxOf(".main-note-title").left);
  });

  test("tapped, a sheet lists its own first, then the others by use; no keyboard comes up", async () => {
    await openTicket();
    await userEvent.click(line());
    await expect.element(panel()).toBeVisible();
    await expect.element(search()).not.toHaveFocus();
    expect(rows()).toEqual(["✓#2026-091", "✓#2026-123", "#重要1", "#舊的0"]);
  });

  test("with a keyboard, ↓ and Space do too", async () => {
    await openTicket();
    await userEvent.click(line());
    await userEvent.keyboard("{ArrowDown} ");
    await expect.poll(lineTags).toEqual(["#2026-12"]);
  });

  test("several are put on and taken off in one go, no row moving, and the list has them after", async () => {
    const { vault, clock } = await openTicket();
    await userEvent.click(line());
    await userEvent.click(option(/^#2026-09/u));
    await userEvent.click(option(/^#重要/u));
    await userEvent.click(option(/^#舊的/u));
    await expect.poll(rows).toEqual(["#2026-090", "✓#2026-123", "✓#重要2", "✓#舊的1"]);
    await expect.poll(lineTags).toEqual(["#2026-12", "#重要", "#舊的"]);
    await userEvent.keyboard("{Escape}");
    await expect.element(panel()).not.toBeInTheDocument();
    await expect.element(line()).toHaveFocus();
    clock.advance(1000);
    await expect.poll(() => titleIn(vault)).toBe("買票 #2026-12 #重要 #舊的");
    await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
    await expect.poll(taskTags).toContainEqual(["#2026-12", "#重要", "#舊的"]);
  });

  test("one nobody has is added; what is no tag is not offered", async () => {
    const { vault, clock } = await openTicket("買票");
    await expect.element(line()).toHaveTextContent("加上標籤");
    await userEvent.click(line());
    for (const none of ["重要 的", "2026", "#"]) {
      await userEvent.fill(search(), none);
      await expect.element(option(/^新增/u)).not.toBeInTheDocument();
    }
    // One there is, whatever its case and with # or not.
    await userEvent.fill(search(), "#重要");
    await expect.poll(rows).toEqual(["#重要1"]);
    await userEvent.fill(search(), "#家裡");
    await expect.poll(rows).toEqual(["新增 #家裡"]);
    await userEvent.click(option("新增 #家裡"));
    await expect.element(search()).toHaveValue("");
    await expect.poll(rows).toContain("✓#家裡1");
    await expect.poll(lineTags).toEqual(["#家裡"]);
    clock.advance(1000);
    await expect.poll(() => titleIn(vault)).toBe("買票 #家裡");
  });

  test("the title is edited by its name alone; a tag typed in it goes to the line", async () => {
    const { vault, clock } = await openTicket();
    await editTitle("買票");
    await expect.element(titleBox()).toHaveValue("買票");
    expect(lineTags()).toEqual(["#2026-09", "#2026-12"]);
    await userEvent.keyboard("和訂位 #重");
    // It completes tags as every box of a title does.
    await expect.poll(() => textsOf(".tag-suggestions .tag-option")).toEqual(["#重要1"]);
    await userEvent.keyboard("{Enter}{Enter}");
    await expect.element(heading("買票和訂位")).toBeVisible();
    expect(lineTags()).toEqual(["#2026-09", "#2026-12", "#重要"]);
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, TICKET))
      .toEqual([{ title: "買票和訂位 #2026-09 #2026-12 #重要" }]);
  });

  test("a title only looked at, or cleared, stays as it was, its tags within it", async () => {
    const title = "#重要 買 #2026-12 票";
    const { vault, clock } = await openTicket(title);
    await editTitle("買 票");
    await userEvent.keyboard("{Enter}");
    await editTitle("買 票");
    await userEvent.fill(titleBox(), " ");
    await userEvent.keyboard("{Enter}");
    await expect.element(heading("買 票")).toBeVisible();
    // Something saved after it, so that nothing is still on its way.
    await userEvent.click(page.getByRole("checkbox", { name: "買 票" }));
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, title)).toEqual([{ status: "done" }]);
  });

  test("Esc lets go of what is typed; the tags stay", async () => {
    await openTicket();
    await editTitle("買票");
    await userEvent.keyboard("去{Escape}");
    await expect.element(heading("買票")).toBeVisible();
    expect(lineTags()).toEqual(["#2026-09", "#2026-12"]);
  });

  test("with the title half typed, a tap on the tags keeps it first", async () => {
    const { vault, clock } = await openTicket();
    await editTitle("買票");
    await userEvent.keyboard("去 #家裡");
    await userEvent.click(line());
    await expect.element(panel()).toBeVisible();
    expect(rows().slice(0, 3)).toEqual(["✓#2026-091", "✓#2026-123", "✓#家裡1"]);
    await userEvent.click(option(/^#2026-12/u));
    clock.advance(1000);
    await expect.poll(() => titleIn(vault)).toBe("買票去 #2026-09 #家裡");
  });

  test("a finished task has them too, and one that is nothing but tags is edited as before", async () => {
    await open("/tasks/ticket", [
      { ...storedTask("#重要", { day: "2026-12-23" }), id: "ticket" },
      { ...storedTask("整理照片 #舊的", { status: "done" }), id: "photos" },
    ]);
    await expect.element(heading("#重要")).toBeVisible();
    expect(document.querySelector(".task-tags-line")).toBeNull();
    await editTitle("#重要");
    await userEvent.keyboard(" 訂位{Enter}");
    await expect.element(heading("訂位")).toBeVisible();
    expect(lineTags()).toEqual(["#重要"]);
    unmountApps();
    await open("/tasks/photos", [
      { ...storedTask("整理照片 #舊的", { status: "done" }), id: "photos" },
    ]);
    await userEvent.click(line());
    await userEvent.click(option(/^#舊的/u));
    await expect.element(line()).toHaveTextContent("加上標籤");
  });

  test("while tasks cannot be changed they are only shown, and nothing when there are none", async () => {
    await open("/tasks/ticket", plan(), { version: 2 });
    await expect.poll(lineTags).toEqual(["#2026-09", "#2026-12"]);
    expect(line().query()).toBeNull();
    unmountApps();
    await open("/tasks/ticket", plan("買票"), { version: 2 });
    await expect.element(heading("買票")).toBeVisible();
    expect(document.querySelector(".task-tags-line")).toBeNull();
  });

  test.each([
    ["en", 320],
    ["ja", 320],
    ["zh-Hant", 411],
  ] as const)("in %s, %i wide, nothing goes past the edge", async (language, width) => {
    await showIn(language);
    await showOnPhone(width, 700);
    await openTicket(`買票 ${Array.from({ length: 12 }, (_, at) => `#標籤-${at}`).join(" ")}`);
    await expect.poll(lineTags).toHaveLength(12);
    expect(document.documentElement.scrollWidth).toBe(width);
    await userEvent.click(
      page.elementLocator(document.querySelector(".task-tags-line") ?? panic("no line")),
    );
    await expect.poll(rows).toHaveLength(15);
    const sheet = document.querySelector(".bottom-sheet-body") ?? panic("no sheet");
    expect(sheet.scrollWidth).toBe(sheet.clientWidth);
  });

  test.runIf(inChromium)("what a finger presses is tall enough, and not over the day", async () => {
    await emulateTouchScreen();
    for (const title of ["買票", TICKET]) {
      await openTicket(title);
      await expect.element(line()).toBeVisible();
      const { top, height } = line().element().getBoundingClientRect();
      expect(height).toBeGreaterThanOrEqual(44);
      const date = document.querySelector("button.task-date") ?? panic("no day");
      const day = date.getBoundingClientRect();
      const hit = (y: number) => document.elementFromPoint(day.left + 12, y)?.closest("button");
      expect(hit(day.bottom - 1)).toBe(date);
      expect(hit(top + 1)).toBe(line().element());
      const pressed = Array.from({ length: 80 }, (_, at) => hit(day.top - 20 + at)).filter(
        (one) => one === date,
      );
      expect(pressed.length).toBeGreaterThanOrEqual(43);
      unmountApps();
    }
  });
});

describe("the title half typed as the window crosses 720px", () => {
  test("goes on from the page to the list and back, the tags neither twice nor gone", async () => {
    await showOnPhone();
    const { vault, clock } = await openTicket();
    await editTitle("買票");
    await userEvent.keyboard("去");
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("買票去 #2026-09 #2026-12");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("和訂位");
    await expect.element(titleBox()).toHaveValue("買票去和訂位 #2026-09 #2026-12");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("買票去和訂位");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard(" #家");
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("買票去和訂位 #2026-09 #2026-12 #家");
    await userEvent.keyboard("裡");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("買票去和訂位 #家裡");
    await userEvent.keyboard("{Enter}");
    await expect.poll(lineTags).toEqual(["#2026-09", "#2026-12", "#家裡"]);
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, TICKET))
      .toEqual([{ title: "買票去和訂位 #2026-09 #2026-12 #家裡" }]);
  });

  test("a tag half typed goes on after the app was in the background too", async () => {
    await showOnPhone();
    const { vault, clock } = await openTicket();
    await editTitle("買票");
    await userEvent.keyboard("去 #家");
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => titleIn(vault)).toBe("買票去 #2026-09 #2026-12 #家");
    hidden.mockRestore();
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("買票去 #2026-09 #2026-12 #家");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("買票去 #家");
    await userEvent.keyboard("裡");
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("買票去 #2026-09 #2026-12 #家裡");
    await userEvent.keyboard("人");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("買票去 #家裡人");
    await userEvent.keyboard("{Enter}");
    clock.advance(1000);
    await expect.poll(() => titleIn(vault)).toBe("買票去 #2026-09 #2026-12 #家裡人");
  });

  test("a name cleared leaves the tags to go on with, and the name if nothing is typed", async () => {
    await showOnPhone();
    const { vault, clock } = await openTicket();
    await editTitle("買票");
    await userEvent.fill(titleBox(), "");
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue(" #2026-09 #2026-12");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("");
    await userEvent.keyboard("訂位{Enter}");
    clock.advance(1000);
    await expect.poll(() => titleIn(vault)).toBe("訂位 #2026-09 #2026-12");
  });

  test("in the background and as the page is left, what is kept has the tags once", async () => {
    await showOnPhone();
    const { vault, router } = await openTicket();
    await editTitle("買票");
    await userEvent.keyboard("去");
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => titleIn(vault)).toBe("買票去 #2026-09 #2026-12");
    hidden.mockRestore();
    await userEvent.keyboard("了");
    await router.navigate({ to: "/tasks" });
    await expect.poll(taskTitles).toContain("買票去了");
    await expect.poll(() => titleIn(vault)).toBe("買票去了 #2026-09 #2026-12");
  });

  test.each([
    ["phone", showOnPhone, "買票去"],
    ["computer", showOnComputer, "買票去 #2026-09 #2026-12"],
  ] as const)(
    "not kept, the tasks being off, it is typed again on coming back, on a %s",
    async (_, showThere, typed) => {
      await showOnPhone();
      const { vault, clock, router } = await openTicket();
      await editTitle("買票");
      await userEvent.keyboard("去");
      vault.writeOutside(TASKS, tasksFileText(plan(), { version: 2 }));
      comeBack();
      await expect.element(page.getByText("現在只能看", { exact: false })).toBeVisible();
      await router.navigate({ to: "/tasks" });
      await expect.poll(taskTitles).toContain("買票");
      await showThere();
      vault.writeOutside(TASKS, tasksFileText(plan()));
      comeBack();
      await expect.element(page.getByText("現在只能看", { exact: false })).not.toBeInTheDocument();
      await userEvent.click(page.getByRole("button", { name: /^買票/u }));
      await expect.element(titleBox()).toHaveValue(typed);
      await userEvent.click(titleBox());
      await userEvent.keyboard("{Enter}");
      clock.advance(1000);
      await expect.poll(() => titleIn(vault)).toBe("買票去 #2026-09 #2026-12");
    },
  );
});

describe("on a project's page on a computer", () => {
  test("a popover, with the focus in the box: ↑↓ and Enter go through the tags", async () => {
    const { vault, clock } = await openProject();
    await expect.element(line()).toHaveAccessibleName("#2026-09，改標籤");
    await userEvent.click(line());
    await expect.element(search()).toHaveFocus();
    expect(rows()).toEqual(["✓#2026-092", "#2026-123", "#重要1", "#舊的0"]);
    // Nothing is chosen yet: Enter takes none off.
    await userEvent.keyboard("{Enter}");
    expect(rows()[0]).toBe("✓#2026-092");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}{ArrowDown}{Enter}");
    await expect.poll(lineTags).toEqual(["#2026-09", "#2026-12", "#重要"]);
    // Part of one is that one before it is another.
    await userEvent.keyboard("舊{Enter}");
    await expect.poll(lineTags).toEqual(["#2026-09", "#2026-12", "#重要", "#舊的"]);
    await expect.element(search()).toHaveValue("");
    await userEvent.keyboard("家裡{Enter}{Escape}");
    await expect.element(panel()).not.toBeInTheDocument();
    await expect.element(line()).toHaveFocus();
    clock.advance(1000);
    await expect
      .poll(() => storedFile(vault).tasks[0]?.title)
      .toBe("去旅行 #2026-09 #2026-12 #重要 #舊的 #家裡");
  });

  test("a press outside closes it", async () => {
    await openProject();
    await userEvent.click(line());
    await expect.element(panel()).toBeVisible();
    await mouse.click(innerWidth - 20, innerHeight - 20);
    await expect.element(panel()).not.toBeInTheDocument();
    await expect.element(line()).toHaveFocus();
  });

  test("Enter takes none off for part of its name: what is typed is added", async () => {
    await openProject("去旅行 #書單");
    await userEvent.click(line());
    await userEvent.keyboard("書");
    await expect.poll(rows).toEqual(["新增 #書", "✓#書單1"]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(lineTags).toEqual(["#書單", "#書"]);
    // Typed whole, it is that one.
    await userEvent.keyboard("書單{Enter}");
    await expect.poll(lineTags).toEqual(["#書"]);
  });

  test("its title is edited by its name alone, and half typed it is kept as the tags are opened", async () => {
    const { vault, clock } = await openProject();
    await editTitle("去旅行");
    await expect.element(titleBox()).toHaveValue("去旅行");
    await userEvent.keyboard("兩天");
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("去旅行兩天");
    await userEvent.click(line());
    await userEvent.click(option(/^#重要/u));
    clock.advance(1000);
    await expect.poll(() => storedFile(vault).tasks[0]?.title).toBe("去旅行兩天 #2026-09 #重要");
  });

  test.runIf(inChromium)("the Enter of an input method only ends its word", async () => {
    await openProject();
    await userEvent.click(line());
    await expect.element(search()).toHaveFocus();
    await compose("ㄐㄧㄚ");
    await userEvent.keyboard("{Enter}");
    expect(lineTags()).toEqual(["#2026-09"]);
    await commit("家裡");
    await expect.poll(rows).toEqual(["新增 #家裡"]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(lineTags).toEqual(["#2026-09", "#家裡"]);
  });
});
