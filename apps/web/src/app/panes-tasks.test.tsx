// The task page (任務頁) in panes (窗格) side by side, with itself, a daily
// note and a note: one list of tasks, and what each pane keeps to itself.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import { canvasSnapshot, inPane as readInPane } from "./canvas/snapshot.ts";
import { clickBeside, editorIn, paneOf, panes, shown, treeRow } from "./panes-testing.ts";
import {
  addressOf,
  comeBack,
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
import { compose } from "./typing-testing.ts";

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

  describe("with a word being composed in its title", () => {
    /** A task open on the task page, 「買票」 and `composed` in its box, with a note and an empty canvas beside. */
    const openComposing = async (composed: string) => {
      const files = { "甲.md": "甲的\n", "板.canvas": "{}" };
      const app = await openAppOn(vaultOf({ ...inTasks(inOrder("買票", "訂房")), ...files }));
      await clickBeside(treeRow("甲"));
      await clickBeside(treeRow("板.canvas"));
      await expect.poll(shown).toEqual(["任務", "甲", "「板.canvas」"]);
      await expect.poll(() => canvasIn().allowed).toBe("all");
      await userEvent.click(titleIn(at(0), "買票"));
      await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
      if (inChromium) await compose(composed);
      else await userEvent.keyboard(composed);
      await expect
        .element(page.getByRole("textbox", { name: "任務的標題" }))
        .toHaveValue(`買票${composed}`);
      return app;
    };
    const canvasIn = () => readInPane(at(2), canvasSnapshot);
    const titlesStored = (vault: MemoryVault) => storedFile(vault).tasks.map(({ title }) => title);

    test("is kept with it and closed by a click in a note, which has the caret and the rest typed", async () => {
      const { vault, clock } = await openComposing("去花蓮");
      await userEvent.click(editorIn("甲"));
      await expect.poll(shown).toEqual(["任務", "「甲」", "板.canvas"]);
      await expect.poll(() => titlesIn(at(0))).toEqual(["買票去花蓮", "訂房"]);
      expect(panes().map(expandedIn)).toEqual([0, 0, 0]);
      if (inChromium) await cdp().send("Input.insertText", { text: "寫" });
      else await userEvent.keyboard("寫");
      await expect.poll(() => editorIn("甲").textContent).toContain("寫");
      clock.advance(1000);
      await expect.poll(() => titlesStored(vault)).toEqual(["買票去花蓮", "訂房"]);
    });

    test("a click on another task in another pane opens that one, and keeps it", async () => {
      await openTwice(inOrder("買票", "訂房"));
      await userEvent.click(titleIn(at(1), "買票"));
      if (inChromium) await compose("去花蓮");
      else await userEvent.keyboard("去花蓮");
      await userEvent.click(titleIn(at(0), "訂房"));
      await expect.poll(() => panes().map(expandedIn)).toEqual([1, 0]);
      await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveValue("訂房");
      await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
      expect(titlesIn(at(1))).toEqual(["買票去花蓮", "訂房"]);
    });

    test("dragging a note's name onto a canvas keeps it, and closes the row", async () => {
      const { vault, clock } = await openComposing("去花蓮");
      const middle = (element: Element | null) => {
        const { x, y, width, height } = (element ?? panic("not there")).getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      };
      const { x, y } =
        at(1).querySelector(".note-name-field")?.getBoundingClientRect() ?? panic("no name");
      const to = middle(at(2).querySelector(".canvas-pane"));
      await mouse.drag({ x: x + 8, y: y + 20 }, to, {
        before: () => expect.poll(() => canvasIn().gesture).toBe("adding"),
      });
      await expect.poll(() => canvasIn().cards).toHaveLength(1);
      await expect.poll(shown).toEqual(["任務", "甲", "「板.canvas」"]);
      await expect.poll(() => panes().map(expandedIn)).toEqual([0, 0, 0]);
      expect(titlesIn(at(0))).toEqual(["買票去花蓮", "訂房"]);
      expect(at(1).querySelector(".note-name-field")?.textContent).toBe("甲");
      clock.advance(3000);
      await expect.poll(() => titlesStored(vault)).toEqual(["買票去花蓮", "訂房"]);
      await expect.poll(() => vault.textOf("板.canvas")).toContain('"file":"甲.md"');
    });

    test("a drag of the name called off leaves the row as it is, to be typed in", async () => {
      await openComposing("去花蓮");
      const { x, y } =
        at(1).querySelector(".note-name-field")?.getBoundingClientRect() ?? panic("no name");
      await mouse.drag({ x: x + 8, y: y + 20 }, { x: x + 8, y: y + 200 });
      await expect.poll(() => canvasIn().gesture).toBe("idle");
      const box = page.getByRole("textbox", { name: "任務的標題" });
      await expect.element(box).toHaveValue("買票去花蓮");
      await expect.element(box).toHaveFocus();
      if (inChromium) await cdp().send("Input.insertText", { text: "去花蓮玩" });
      else await userEvent.keyboard("玩");
      await expect.element(box).toHaveValue("買票去花蓮玩");
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => titlesIn(at(0))).toEqual(["買票去花蓮玩", "訂房"]);
    });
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

  test("so does the button in its row, open since before there was one", async () => {
    const { vault } = await openTwice([linked()], { "專案/旅行/日程.md": "" });
    await userEvent.click(titleIn(at(1), "去旅行"));
    await expect.poll(() => panes().map(expandedIn)).toEqual([0, 1]);
    vault.writeOutside(MAIN_NOTE, "行程\n");
    comeBack();
    await clickBeside(inPane(at(1)).getByRole("button", { name: "打開主筆記" }));
    await expect.poll(shown).toEqual(["任務", "任務", "「去旅行」"]);
  });
});

describe("in a pane 320px wide", () => {
  /** The pane on the right, the line before it moved as far as it goes. */
  const narrow = async () => {
    const line = page.getByRole("separator", { name: "窗格寬度" }).element();
    if (line instanceof HTMLElement) line.focus();
    await userEvent.keyboard("{End}");
    const pane = panes().at(-1) ?? panic("no pane");
    await expect.poll(() => Math.round(pane.getBoundingClientRect().width)).toBe(320);
    return pane;
  };
  const expectNoScrolling = (pane: HTMLElement) => {
    expect(pane.scrollWidth).toBe(pane.clientWidth);
    const { left } = pane.getBoundingClientRect();
    const right = left + pane.clientWidth;
    const out = Array.from(pane.querySelectorAll("button, input, textarea, .task-row"))
      .filter((element) => element.checkVisibility())
      .map((element) => ({ name: element.className, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.left < left - 1 || box.right > right + 1));
    expect(out.map(({ name }) => name)).toEqual([]);
  };
  const long = "把去年夏天在花蓮拍的照片整理好寄給每一個一起去的人";

  test("a daily note's tasks with one open", async () => {
    const task = storedTask(long, {
      day: "2026-12-23",
      description: "https://例.tw/".padEnd(90, "a"),
    });
    const below = storedTask(`${long}之一`, { parent: task.id, day: "2027-01-05" });
    const vault = vaultOf({
      ...inTasks([task, below, storedTask("在下面", { parent: below.id })]),
      [DAY]: "早上\n",
      ".kushi/settings.json": JSON.stringify({
        version: 1,
        changedAt: "2026-12-20T09:00:00.000Z",
        dailyNotes: { folder: "日記" },
      }),
    });
    await openAppOn(vault, "/n/想法.md");
    await clickBeside(page.getByRole("link", { name: /^今天/u }));
    await expect.poll(shown).toEqual(["想法", "「2026-12-23」"]);
    const pane = await narrow();
    await userEvent.click(titleIn(pane, long));
    await expect.poll(() => expandedIn(pane)).toBe(1);
    await expect.element(inPane(pane).getByRole("button", { name: "連結目錄…" })).toBeVisible();
    expectNoScrolling(pane);
  });

  test("a main note's top with a subtask open", async () => {
    const top = storedTask(long, { folder: "專案/旅行", day: "2026-12-23" });
    const below = storedTask(`${long}之一`, { parent: top.id, day: "2027-01-05" });
    const vault = vaultOf({
      ...inTasks([top, below, storedTask("在下面", { parent: below.id })]),
      [MAIN_NOTE]: "行程\n",
    });
    await openAppOn(vault, "/n/想法.md");
    await clickBeside(page.getByRole("link", { name: /^任務/u }));
    await userEvent.click(titleIn(at(1), long));
    await expect.poll(shown).toEqual(["想法", `「${long}」`]);
    const pane = await narrow();
    expectNoScrolling(pane);
    await userEvent.click(titleIn(pane, `${long}之一`));
    await expect.poll(() => expandedIn(pane)).toBe(1);
    expectNoScrolling(pane);
    await userEvent.click(inPane(pane).getByRole("button", { name: long, exact: true }));
    await expect.element(inPane(pane).getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
    expectNoScrolling(pane);
  });
});

test("the subtasks folded in one and in another are both remembered; what is on screen stays each one's own", async () => {
  const trees = ["旅行", "搬家"].map((name) => {
    const top = storedTask(name, { folder: `專案/${name}` });
    const middle = storedTask(`${name}準備`, { parent: top.id });
    return [top, middle, storedTask(`${name}清單`, { parent: middle.id })];
  });
  const [trip, move] = ["專案/旅行/README.md", "專案/搬家/README.md"];
  const vault = vaultOf({ ...inTasks(trees.flat()), [trip]: "旅行的\n", [move]: "搬家的\n" });
  const { router } = await openAppOn(vault, `/n/${trip}`);
  await runInPalette("向右分割");
  await expect.poll(shown).toEqual(["旅行", "「旅行」"]);
  await router.navigate({ to: "/n/$", params: { _splat: move } });
  await expect.poll(shown).toEqual(["旅行", "「搬家」"]);
  const fold = (pane: HTMLElement, name: string) =>
    inPane(pane).getByRole("button", { name: `「${name}準備」的子任務` });
  await userEvent.click(fold(at(0), "旅行"));
  await userEvent.click(fold(at(1), "搬家"));
  await expect.element(fold(at(0), "旅行")).toHaveAttribute("aria-expanded", "false");
  // Read again by a page opened since: each of the two is as it was left.
  await router.navigate({ to: "/n/$", params: { _splat: trip } });
  await expect.poll(shown).toEqual(["旅行", "「旅行」"]);
  await expect.element(fold(at(1), "旅行")).toHaveAttribute("aria-expanded", "false");
  // Shown again in one, it stays folded in the other.
  await userEvent.click(fold(at(1), "旅行"));
  await expect.element(fold(at(1), "旅行")).toHaveAttribute("aria-expanded", "true");
  expect(fold(at(0), "旅行").element().getAttribute("aria-expanded")).toBe("false");
  await router.navigate({ to: "/n/$", params: { _splat: move } });
  await expect.element(fold(at(1), "搬家")).toHaveAttribute("aria-expanded", "false");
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
