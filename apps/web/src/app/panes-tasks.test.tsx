// The task page (任務頁) in panes (窗格) side by side, with itself, a daily
// note and a note: one list of tasks, and what each pane keeps to itself.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { clickBeside, editorIn, paneOf, panes, shown, treeRow } from "./panes-testing.ts";
import {
  addressOf,
  runInPalette,
  showFileTreeIn,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import {
  clickLineBox,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";

beforeEach(async () => {
  showFileTreeIn("筆記庫");
  // Where another test left it, it could be over a row, which then says its day.
  await mouse.move(0, 0);
});
afterEach(unmountApps);

const TASKS = ".kushi/tasks.json";
const DAY = "日記/2026-12-23.md";
const MAIN_NOTE = "專案/旅行/README.md";

const inTasks = (tasks: readonly StoredTask[]) => ({ [TASKS]: tasksFileText(tasks) });
const tasksLink = () => page.getByRole("link", { name: /^任務/u });

/** Tasks one after another in the list, which has the newest first: each made an hour before the last. */
const inOrder = (...titles: readonly string[]) =>
  titles.map((title, index) =>
    storedTask(title, {}, new Date(Date.UTC(2026, 11, 20, 12 - index)).toISOString()),
  );

/** The task page in two panes, the one on the right in use. */
const openTwice = async (
  tasks: readonly StoredTask[],
  files: Readonly<Record<string, string>> = {},
) => {
  const app = await openAppOn(vaultOf({ ...inTasks(tasks), ...files }));
  await clickBeside(tasksLink());
  await expect.poll(shown).toEqual(["任務", "「任務」"]);
  await expect.poll(() => panes().map(titlesIn)).toEqual([titlesIn(at(1)), titlesIn(at(0))]);
  return app;
};

/** The pane on screen that is `index` from the left. */
const at = (index: number): HTMLElement => panes()[index] ?? panic(`no pane ${index}`);
const titlesIn = (pane: HTMLElement) =>
  Array.from(pane.querySelectorAll(".task-title"), (title) => title.textContent);
const inPane = (pane: HTMLElement) => page.elementLocator(pane);
const boxIn = (pane: HTMLElement, title: string) =>
  inPane(pane).getByRole("checkbox", { name: title, exact: true });
const titleIn = (pane: HTMLElement, title: string) =>
  inPane(pane).getByRole("button", { name: new RegExp(`^${title}，`, "u") });
/** Each title in `pane` with whether its box is checked. */
const boxesIn = (pane: HTMLElement) =>
  Array.from(pane.querySelectorAll(".task-row .task-check"), (box) => [
    box.getAttribute("aria-label"),
    box.getAttribute("aria-checked"),
  ]);
const expandedIn = (pane: HTMLElement) => pane.querySelectorAll(".task-row[data-expanded]").length;
const focusedPane = () => panes().findIndex((pane) => pane.contains(document.activeElement));
const chooseIn = async (pane: HTMLElement, title: string, item: string) => {
  const row = boxIn(pane, title).element().closest(".task-row") ?? panic(`no row of ${title}`);
  await userEvent.hover(row);
  await userEvent.click(page.elementLocator(row).getByRole("button", { name: "這個任務的選單" }));
  await userEvent.click(page.getByRole("menuitem", { name: item, exact: true }));
};
const duplicateIds = () => {
  const ids = Array.from(document.querySelectorAll("[id]"), ({ id }) => id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
};
const statusOf = (vault: MemoryVault, title: string) =>
  storedFile(vault).tasks.find((task) => task.title === title)?.status;

describe("the task page in several panes", () => {
  test("Ctrl+Shift and a click on 任務 opens one more, and no two things on the page have one id", async () => {
    await openTwice([storedTask("買票"), storedTask("訂房", { day: "2026-12-23" })]);
    await clickBeside(tasksLink());
    await expect.poll(shown).toEqual(["任務", "任務", "「任務」"]);
    await expect.poll(() => titlesIn(at(2))).toEqual(["訂房", "買票"]);
    expect(duplicateIds()).toEqual([]);
  });

  test("a task done, put on another day, added, deleted and brought back is so in the other at once", async () => {
    const { vault, clock } = await openTwice(inOrder("買票", "訂房"));
    const both = (read: (pane: HTMLElement) => unknown) => panes().map(read);
    await userEvent.click(boxIn(at(1), "買票"));
    await expect
      .poll(() => both(boxesIn))
      .toEqual(
        Array.from({ length: 2 }, () => [
          ["買票", "true"],
          ["訂房", "false"],
        ]),
      );
    await userEvent.click(inPane(at(0)).getByRole("button", { name: "排日期，「訂房」的日期" }));
    await userEvent.click(page.getByRole("menuitem", { name: /^今天/u }));
    const today = (pane: HTMLElement) =>
      pane.querySelector('[aria-label^="今天"] .task-title')?.textContent;
    await expect.poll(() => both(today)).toEqual(["訂房", "訂房"]);
    await userEvent.fill(inPane(at(0)).getByRole("textbox", { name: "新增任務" }), "帶傘");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => both((pane) => titlesIn(pane).includes("帶傘"))).toEqual([true, true]);
    await chooseIn(at(1), "帶傘", "刪除");
    await expect
      .poll(() => both((pane) => titlesIn(pane).includes("帶傘")))
      .toEqual([false, false]);
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(() => both((pane) => titlesIn(pane).includes("帶傘"))).toEqual([true, true]);
    clock.advance(1000);
    await expect.poll(() => statusOf(vault, "買票")).toBe("done");
  });

  test("a daily note's tasks and a task line in a note go along with it", async () => {
    const onDay = storedTask("澆花", { day: "2026-12-23" });
    const inNote = { ...storedTask("寫信"), id: "t-a1" };
    const vault = vaultOf({
      ...inTasks([onDay, inNote]),
      [DAY]: "早上\n",
      "清單.md": "這週\n- [ ] 寫信 ^t-a1\n",
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
    });
    await openAppOn(vault);
    await clickBeside(page.getByRole("link", { name: /^今天/u }));
    await clickBeside(treeRow("清單"));
    await expect.poll(shown).toEqual(["任務", "2026-12-23", "「清單」"]);
    await expect.poll(() => boxesIn(at(1))).toEqual([["澆花", "false"]]);
    await userEvent.click(boxIn(at(0), "澆花"));
    await expect.poll(() => boxesIn(at(1))).toEqual([["澆花", "true"]]);
    await userEvent.click(boxIn(at(0), "寫信"));
    const line = () =>
      at(2).querySelectorAll<HTMLElement>(".kushi-line")[1] ?? panic("no line in the note");
    await expect.poll(() => line().textContent).toContain("[x]");
    await clickLineBox(line());
    await expect.poll(() => line().textContent).toContain("[ ]");
    await expect
      .poll(() => boxesIn(at(0)))
      .toEqual([
        ["澆花", "true"],
        ["寫信", "false"],
      ]);
  });

  test("已完成 is open in one alone, and each keeps in place what was finished while it was there", async () => {
    await openTwice([...inOrder("買票", "訂房"), storedTask("舊的", { status: "done" })]);
    const toggles = () => panes().map((pane) => pane.querySelector(".finished-tasks-toggle"));
    await userEvent.click(toggles()[1] ?? document.body);
    await expect
      .poll(() => toggles().map((toggle) => toggle?.getAttribute("aria-expanded")))
      .toEqual(["false", "true"]);
    await userEvent.click(boxIn(at(1), "買票"));
    await clickBeside(tasksLink());
    await expect.poll(shown).toEqual(["任務", "任務", "「任務」"]);
    // Where it was finished it stays in its place; opened since, the page has it with the finished ones.
    expect(titlesIn(at(0))).toEqual(["買票", "訂房"]);
    await expect.poll(() => titlesIn(at(2))).toEqual(["訂房"]);
  });
});

describe("a task open in one pane", () => {
  test("is kept and closed by a click in another, which may open it then", async () => {
    const { vault, clock } = await openTwice(inOrder("買票", "訂房"));
    await userEvent.click(titleIn(at(1), "買票"));
    await expect.poll(() => panes().map(expandedIn)).toEqual([0, 1]);
    await userEvent.keyboard("去花蓮");
    await userEvent.click(titleIn(at(0), "買票"));
    await expect.poll(() => panes().map(expandedIn)).toEqual([1, 0]);
    await expect
      .element(page.getByRole("textbox", { name: "任務的標題" }))
      .toHaveValue("買票去花蓮");
    expect(shown()).toEqual(["「任務」", "任務"]);
    expect(titlesIn(at(1))).toEqual(["買票去花蓮", "訂房"]);
    clock.advance(1000);
    await expect
      .poll(() => storedFile(vault).tasks.map(({ title }) => title))
      .toContain("買票去花蓮");
  });

  test("is kept and closed by a command that goes to another", async () => {
    await openTwice([storedTask("買票")]);
    await userEvent.click(titleIn(at(1), "買票"));
    await userEvent.keyboard("去花蓮");
    await runInPalette("切換到下一格");
    await expect.poll(shown).toEqual(["「任務」", "任務"]);
    await expect.poll(() => panes().map(expandedIn)).toEqual([0, 0]);
    expect(panes().map(titlesIn)).toEqual([["買票去花蓮"], ["買票去花蓮"]]);
  });
});

describe("the focus", () => {
  test("stays in the pane as a task is closed by Esc, deleted, brought back, moved, reopened and put on a day", async () => {
    const vault = vaultOf({
      ...inTasks([
        storedTask("買票", { day: "2026-12-23" }),
        storedTask("訂房", { day: "2026-12-23" }),
        storedTask("澆花", { day: "2026-12-23" }),
      ]),
      [DAY]: "早上\n",
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
    });
    // The daily note first on the page, with the same tasks.
    await openAppOn(vault, `/n/${DAY}`);
    await clickBeside(tasksLink());
    await expect.poll(shown).toEqual(["2026-12-23", "「任務」"]);
    await expect.poll(() => titlesIn(at(0))).toHaveLength(3);
    const stays = async (what: () => string | null | undefined, name: string) => {
      await expect.poll(what).toBe(name);
      expect([focusedPane(), shown()[1]]).toEqual([1, "「任務」"]);
    };
    const label = () => document.activeElement?.getAttribute("aria-label");
    await userEvent.click(titleIn(at(1), "買票"));
    await userEvent.keyboard("{Escape}");
    await stays(() => document.activeElement?.textContent, "買票");
    await chooseIn(at(1), "買票", "刪除");
    await stays(label, "訂房");
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await stays(label, "買票");
    await chooseIn(at(1), "訂房", "移到…底下");
    await userEvent.keyboard("買票{Enter}");
    await expect.poll(() => titlesIn(at(1))).toContain("訂房");
    expect(focusedPane()).toBe(1);
    await userEvent.click(boxIn(at(1), "澆花"));
    await userEvent.click(boxIn(at(1), "澆花"));
    await stays(label, "澆花");
    await userEvent.click(inPane(at(1)).getByRole("button", { name: /，「澆花」的日期$/u }));
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/u }));
    await expect.poll(() => titlesIn(at(0))).not.toContain("澆花");
    expect([focusedPane(), shown()[1]]).toEqual([1, "「任務」"]);
  });

  test("復原 pressed once another pane is in use leaves that one in use", async () => {
    await openTwice(inOrder("買票", "訂房"), { "甲.md": "甲\n" });
    await userEvent.click(treeRow("甲"));
    await expect.poll(shown).toEqual(["任務", "「甲」"]);
    await chooseIn(at(0), "買票", "刪除");
    await expect.poll(() => titlesIn(at(0))).toEqual(["訂房"]);
    await userEvent.click(editorIn("甲"));
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(() => titlesIn(at(0))).toEqual(["買票", "訂房"]);
    expect(shown()).toEqual(["任務", "「甲」"]);
  });
});

describe("a main note (主筆記) from its task", () => {
  const files = { [MAIN_NOTE]: "行程\n" };
  const linked = () => storedTask("去旅行", { folder: "專案/旅行" });

  test("takes the place of the task page it is opened from; Ctrl+Shift opens it beside", async () => {
    const { router } = await openTwice([linked(), storedTask("買票")], files);
    await expect.element(titleIn(at(0), "去旅行")).toHaveAttribute("data-to-main-note");
    await clickBeside(titleIn(at(0), "去旅行"));
    await expect.poll(shown).toEqual(["任務", "「去旅行」", "任務"]);
    await userEvent.click(
      paneOf("去旅行").querySelector("[data-apart][aria-label]") ?? document.body,
    );
    await expect.poll(shown).toEqual(["「任務」", "任務"]);
    await userEvent.click(titleIn(at(1), "去旅行"));
    await expect.poll(shown).toEqual(["任務", "「去旅行」"]);
    await expect.poll(() => addressOf(router)).toBe(`/n/${MAIN_NOTE}`);
  });
});

test("on a phone, 任務 opened over a note is a page of its own though a pane behind has it: back is the note", async () => {
  const vault = vaultOf({ ...inTasks([storedTask("買票")]), "甲.md": "甲的\n" });
  const { router } = await openAppOn(vault);
  await clickBeside(treeRow("甲"));
  await expect.poll(shown).toEqual(["任務", "「甲」"]);
  await showOnPhone();
  await expect.poll(shown).toEqual(["「甲」"]);
  const { length } = router.history;
  await runInPalette("任務");
  await expect.poll(shown).toEqual(["「任務」"]);
  expect(router.history.length).toBe(length + 1);
  router.history.back();
  await expect.poll(shown).toEqual(["「甲」"]);
  await showOnComputer();
  await expect.poll(shown).toEqual(["任務", "「甲」"]);
});
