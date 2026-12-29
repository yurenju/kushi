import { afterEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse, withClipboard } from "../editor/view/testing.ts";
import {
  asksToConfirmLeaving,
  comeBack,
  emulateTouchScreen,
  touchTap,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  taskGroups,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { compose, frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const NOTE = "兩個晚上，離車站近。\n- 先問朋友\n- [ ] 要能免費取消";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

/** Opens the task page with a vault that has `tasks`, and `files` besides. */
const openTasks = async (
  tasks: readonly StoredTask[],
  files: Readonly<Record<string, string>> = {},
) => {
  const app = await openAppOn(vaultOf({ [TASKS]: tasksFileText(tasks), ...files }));
  await expect.poll(taskTitles).not.toEqual([]);
  return app;
};

const plan = () => [
  storedTask("訂旅館", { day: "2026-12-23", description: NOTE }),
  storedTask("繳電話費", { day: "2026-12-23" }),
  storedTask("還書", { day: "2026-12-28" }),
];

const titleOf = (title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title}，(有說明，)?(修改標題|看說明)$`) });
const rowOf = (title: string) =>
  titleOf(title).element().closest("li") ?? panic(`no row of ${title}`);
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const description = () => page.getByRole("textbox", { name: "說明" });
const text = () => description().element().textContent;
/** What each line of the description shows. */
const lines = () =>
  Array.from(description().element().querySelectorAll(".kushi-line"), (line) => line.textContent);
const expanded = () => document.querySelector(".task-row[data-expanded]") ?? panic("none open");

const open = async (title: string) => {
  await userEvent.click(titleOf(title));
  await expect.element(titleBox()).toHaveFocus();
};
/** Opens the task and puts the caret at the end of its description. */
const write = async (title: string, typed: string) => {
  await open(title);
  await userEvent.keyboard("{Tab}");
  await expect.element(description()).toHaveFocus();
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${typed}`);
};
const closed = () => expect.element(description()).not.toBeInTheDocument();

/** Has another device add a change to the task made as `title`, and this one read it. */
const changeElsewhere = async (vault: MemoryVault, title: string, set: Record<string, unknown>) => {
  const tasks = storedFile(vault).tasks.map((task) =>
    task.changes[0]?.set["title"] === title
      ? {
          ...task,
          changes: [
            ...task.changes,
            { id: crypto.randomUUID(), at: new Date(2026, 11, 23, 8).toISOString(), set },
          ],
        }
      : task,
  );
  const reads = vi.spyOn(vault, "readNote");
  vault.writeOutside(TASKS, tasksFileText(tasks));
  comeBack();
  await expect.poll(() => reads.mock.settledResults.map(({ type }) => type)).toContain("fulfilled");
  await frame();
};

test("a symbol typed over selected text in a description goes on both sides of it", async () => {
  await openTasks([storedTask("訂旅館", { day: "2026-12-23", description: "離車站近" })]);
  await write("訂旅館", "{ControlOrMeta>}a{/ControlOrMeta}~~");
  await expect.poll(lines).toEqual(["~~離車站近~~"]);
});

describe("expanding a task", () => {
  test("a click on its title: the title to edit, the description under it, the rest where it was", async () => {
    await openTasks(plan());
    const before = rowOf("訂旅館").querySelector(".task-date")?.getBoundingClientRect();
    await open("訂旅館");
    await expect.element(titleBox()).toHaveValue("訂旅館");
    expect(lines()).toEqual(["兩個晚上，離車站近。", "- 先問朋友", "- [ ] 要能免費取消"]);
    expect(expanded().querySelector(".task-date")?.getBoundingClientRect().top).toBe(before?.top);
    expect(description().element().getBoundingClientRect().top).toBeGreaterThan(
      titleBox().element().getBoundingClientRect().top + 24,
    );
  });

  test("a table in the description is drawn as one", async () => {
    await openTasks([
      storedTask("訂旅館", {
        day: "2026-12-23",
        description: "| 旅館 | 價格 |\n|---|--:|\n| 甲 | 900 |",
      }),
    ]);
    await open("訂旅館");
    const cells = description().element().querySelectorAll<HTMLElement>("[role=cell]");
    expect(Array.from(cells, (cell) => cell.innerText.trim())).toEqual(["甲", "900"]);
    // Its button is on none of the row's own.
    const box = (selector: string) =>
      (document.querySelector(selector) ?? panic(`no ${selector}`)).getBoundingClientRect();
    expect(box(".kushi-table-toggle").top).toBeGreaterThanOrEqual(
      box(".task-row[data-expanded] .task-date").bottom,
    );
  });

  test("the first column of a wide table there is of the row's colour", async () => {
    const row = (cell: string) => `|${` ${cell} |`.repeat(14)}`;
    const wide = [row("很寬的一欄"), row("---"), row("很寬的一格")].join("\n");
    await openTasks([storedTask("訂旅館", { day: "2026-12-23", description: wide })]);
    await open("訂旅館");
    const cell = description().element().querySelector("[role=cell]") ?? panic("no cell");
    expect(getComputedStyle(cell).position).toBe("sticky");
    expect(getComputedStyle(cell).backgroundColor).toBe(
      getComputedStyle(expanded()).backgroundColor,
    );
  });

  test("one with no description says where to write it; typed in, that goes", async () => {
    await openTasks(plan());
    await open("繳電話費");
    const hint = () =>
      getComputedStyle(
        description().element().closest(".task-description") ?? panic("no description"),
        "::before",
      ).content;
    expect(hint()).toBe('"加上說明"');
    await userEvent.keyboard("{Tab}月底前");
    expect(hint()).toBe("none");
  });

  test("another one's title opens that one, and keeps what was typed in the first", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "月底前");
    await open("訂旅館");
    expect(document.querySelectorAll("[data-expanded]")).toHaveLength(1);
    await expect.element(titleBox()).toHaveValue("訂旅館");
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底前" }]);
  });

  test("a mark after the title says it has one, not while it is open", async () => {
    await openTasks(plan());
    const marks = () => document.querySelectorAll('.task-row [role=img][aria-label="有說明"]');
    expect(marks()).toHaveLength(1);
    expect(rowOf("訂旅館").contains(marks()[0] ?? null)).toBe(true);
    await expect
      .element(page.getByRole("button", { name: "訂旅館，有說明，修改標題" }))
      .toBeVisible();
    await open("訂旅館");
    expect(marks()).toHaveLength(0);
  });

  test("a done and a cancelled one can be written in too", async () => {
    const { vault, clock } = await openTasks([
      storedTask("寄草稿", { status: "done" }),
      storedTask("借攝影棚", { status: "cancelled" }),
      ...plan(),
    ]);
    await userEvent.click(page.getByRole("button", { name: "已完成" }));
    for (const title of ["寄草稿", "借攝影棚"]) {
      await write(title, "結論{Escape}");
      await closed();
    }
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "寄草稿")).toEqual([{ description: "結論" }]);
    await expect.poll(() => changesOf(vault, "借攝影棚")).toEqual([{ description: "結論" }]);
  });
});

describe("keeping what is typed", () => {
  test("title and description are one change; the file has the text as typed", async () => {
    const { vault, clock } = await openTasks(plan());
    await open("繳電話費");
    await userEvent.keyboard("和網路費{Tab}月底前{Enter}- 帶帳單{Escape}");
    await closed();
    await expect.element(titleOf("繳電話費和網路費")).toHaveFocus();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ title: "繳電話費和網路費", description: "月底前\n- 帶帳單" }]);
  });

  test("nothing is recorded when nothing changed, nor for only space", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("訂旅館", "{Escape}");
    await closed();
    await write("繳電話費", "  {Enter}{Escape}");
    await closed();
    clock.advance(1000);
    await frame();
    expect(changesOf(vault, "訂旅館")).toEqual([]);
    expect(changesOf(vault, "繳電話費")).toEqual([]);
  });

  test("a press outside keeps it and closes it, and does what was pressed in the same press", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("訂旅館", "{Enter}還有早餐{Enter}在一樓");
    // Below it: as the row closes it moves up from under the pointer.
    await userEvent.click(page.getByRole("checkbox", { name: "繳電話費" }));
    await closed();
    await expect.element(page.getByRole("checkbox", { name: "繳電話費" })).toBeChecked();
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "訂旅館")).toHaveLength(1);
    expect(changesOf(vault, "繳電話費")).toEqual([{ status: "done" }]);
  });

  test("a press where nothing is closes it too; one in the row does not, nor a drag out of it", async () => {
    await openTasks(plan());
    await open("訂旅館");
    const { left, top, right, bottom } = description().element().getBoundingClientRect();
    await mouse.click(left - 10, bottom - 5);
    await expect.element(description()).toBeVisible();
    await mouse.move(left + 40, top + 10);
    await mouse.down(left + 40, top + 10);
    await mouse.move(right + 60, bottom + 200);
    await mouse.up(right + 60, bottom + 200);
    await frame();
    await expect.element(description()).toBeVisible();
    await mouse.click(right + 60, bottom + 200);
    await closed();
  });

  test("leaving the page keeps it", async () => {
    const { vault, clock, router } = await openTasks(plan());
    await write("繳電話費", "月底前");
    await router.navigate({ to: "/" });
    await closed();
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底前" }]);
  });

  test("so does the app going to the background, or a reload, which is asked about first: it stays open", async () => {
    const { vault } = await openTasks(plan());
    await write("繳電話費", "月底前");
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底前" }]);
    hidden.mockRestore();
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("，去超商");
    expect(asksToConfirmLeaving()).toBe(true);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ description: "月底前" }, { description: "月底前，去超商" }]);
    await expect.element(description()).toBeVisible();
  });

  test("finishing the task from its open row keeps it first", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "已經繳了");
    await userEvent.click(page.getByRole("checkbox", { name: "繳電話費" }));
    await expect.element(page.getByRole("checkbox", { name: "繳電話費" })).toBeChecked();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ description: "已經繳了" }, { status: "done" }]);
  });

  test("so does another day: its menu opens over the open row, the day moves it", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "月底前");
    await userEvent.click(page.getByRole("button", { name: "今天，「繳電話費」的日期" }));
    await expect.element(description()).toBeVisible();
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/ }));
    await closed();
    expect(taskGroups()[1]?.[2]).toContainEqual(["繳電話費", "明天"]);
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ description: "月底前" }, { day: "2026-12-24" }]);
  });
});

describe("the keyboard", () => {
  test("Enter in the title keeps and closes; Esc there gives up the title, not the description", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "月底前");
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("別的{Escape}");
    await closed();
    await expect.element(titleOf("繳電話費")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("和網路費{Enter}");
    await closed();
    await expect.element(titleOf("繳電話費和網路費")).toHaveFocus();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ description: "月底前" }, { title: "繳電話費和網路費" }]);
  });

  test("↓ goes to the description from the title's last row only; ↑ comes back from its first", async () => {
    const long = "把每一張舊照片都看過一次再決定要留哪幾張".repeat(4);
    await openTasks([storedTask(long, { description: "一\n二" })]);
    await open(long);
    await userEvent.keyboard("{ControlOrMeta>}{Home}{/ControlOrMeta}");
    const element = titleBox().element();
    const box = element instanceof HTMLTextAreaElement ? element : panic("no box");
    box.setSelectionRange(0, 0);
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(titleBox()).toHaveFocus();
    expect(box.selectionStart).toBeGreaterThan(0);
    box.setSelectionRange(long.length, long.length);
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("〇{ArrowDown}");
    expect(text()).toBe("〇一二");
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    await expect.element(titleBox()).toHaveFocus();
  });

  test("Tab on from the description closes it, the focus on what comes next", async () => {
    await openTasks(plan());
    await write("繳電話費", "月底前{Tab}");
    // Still in the row: what adds a subtask.
    await expect.element(page.getByRole("textbox", { name: "新增子任務" })).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByRole("button", { name: "連結目錄…" })).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await closed();
    await expect.element(page.getByRole("checkbox", { name: "還書" })).toHaveFocus();
  });

  test("Quick Add over it leaves it open, and the caret comes back", async () => {
    await openTasks(plan());
    await write("繳電話費", "月底");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    const quickAdd = page.getByRole("dialog", { name: "新增任務" });
    await expect.element(quickAdd).toBeVisible();
    await userEvent.keyboard("買票{Enter}");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("前");
    expect(text()).toBe("月底前");
  });

  test("the quick switcher over it leaves it open too", async () => {
    await openTasks(plan());
    await write("繳電話費", "月底");
    await userEvent.keyboard("{ControlOrMeta>}o{/ControlOrMeta}");
    await expect.element(page.getByRole("dialog")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("前");
    expect(text()).toBe("月底前");
  });

  test.each([
    ["isComposing", { isComposing: true }],
    // Safari sends the composition's last keydown as keyCode 229 after compositionend.
    ["keyCode 229", { keyCode: 229 }],
  ])("an input method's keys (%s) neither close nor leave either", async (_, composing) => {
    await openTasks(plan());
    await write("繳電話費", "月底前");
    const press = (on: Element, ...keys: readonly string[]) => {
      for (const key of keys) {
        on.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...composing }),
        );
      }
    };
    press(description().element(), "Escape", "Enter", "ArrowUp");
    await frame();
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("{ArrowUp}");
    press(titleBox().element(), "Escape", "Enter", "ArrowDown", "Tab");
    await frame();
    await expect.element(titleBox()).toHaveFocus();
  });

  // A composition over CDP (docs/agents/editor-input.md): only Chromium.
  test.runIf(inChromium)("a word composed is in it, with the hint gone meanwhile", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "");
    await compose("ㄩㄝˋ");
    expect(description().element().closest(".task-description")?.hasAttribute("data-empty")).toBe(
      false,
    );
    await cdp().send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Process",
      code: "Escape",
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
    await cdp().send("Input.insertText", { text: "月底" });
    await userEvent.keyboard("{Escape}");
    await closed();
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底" }]);
  });
});

describe("it is written as a note is", () => {
  test("Enter goes on with a list; a box is checked, and never a task", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("訂旅館", "{Enter}含早餐");
    expect(lines().at(-1)).toBe("- [ ] 含早餐");
    expect(description().element().querySelector(".kushi-task-tag")).toBeNull();
    const mark = description().element().querySelectorAll(".kushi-task-mark")[0];
    const { right, top, height } = (mark ?? panic("no box")).getBoundingClientRect();
    await mouse.click(right - 5, top + height / 2);
    await userEvent.keyboard("{Escape}");
    await closed();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "訂旅館"))
      .toEqual([
        { description: "兩個晚上，離車站近。\n- 先問朋友\n- [x] 要能免費取消\n- [ ] 含早餐" },
      ]);
    expect(storedFile(vault).tasks).toHaveLength(3);
  });

  test("[[ suggests notes; Esc closes only the list; ⌘-click opens the link, all kept first", async () => {
    const { vault, clock, router } = await openTasks(plan(), { "旅行/京都.md": "# 京都\n" });
    await write("繳電話費", "看 [[[[京");
    const list = page.getByRole("listbox", { name: "連結建議" });
    await expect.element(list).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(list).not.toBeInTheDocument();
    await expect.element(description()).toBeVisible();
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}[[[[京");
    await expect.element(list).toBeVisible();
    await userEvent.keyboard("{Enter}");
    expect(text()).toBe("看 [[京都]]");
    await userEvent.keyboard("{Enter}好");
    await userEvent.click(description().getByText("京都", { exact: true }), {
      modifiers: ["ControlOrMeta"],
    });
    await expect.poll(() => decodeURI(router.state.location.pathname)).toBe("/n/旅行/京都.md");
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ description: "看 [[京都]]\n好" }]);
  });
});

describe("with other devices", () => {
  test("their change shows once it closes, and both are kept", async () => {
    const { vault, clock } = await openTasks(plan());
    await write("繳電話費", "月底");
    await changeElsewhere(vault, "繳電話費", { day: "2026-12-30" });
    await expect.element(description()).toHaveFocus();
    await userEvent.keyboard("前{Escape}");
    await closed();
    expect(taskGroups()[1]?.[2]).toContainEqual(["繳電話費", "12/30 週三"]);
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "繳電話費"))
      .toEqual([{ day: "2026-12-30" }, { description: "月底前" }]);
  });

  test("a description written there is not put back by closing this one as it was", async () => {
    const { vault, clock } = await openTasks(plan());
    await open("繳電話費");
    await changeElsewhere(vault, "繳電話費", { description: "別處寫的" });
    await userEvent.keyboard("{Enter}");
    await closed();
    clock.advance(1000);
    await frame();
    expect(changesOf(vault, "繳電話費")).toEqual([{ description: "別處寫的" }]);
    await open("繳電話費");
    expect(text()).toBe("別處寫的");
  });
});

test.runIf(inChromium)("a finger reaches a box in it from all around the box", async () => {
  await emulateTouchScreen();
  await openTasks(plan());
  await open("訂旅館");
  const line = description().element().querySelectorAll(".kushi-line")[2] ?? panic("no line");
  const { left, top } = line.getBoundingClientRect();
  const textStart = left + parseFloat(getComputedStyle(line).paddingLeft);
  await touchTap({ x: textStart - 2, y: top + 2 });
  await expect.poll(() => lines()[2]).toBe("- [x] 要能免費取消");
  await touchTap({ x: textStart - 40, y: top + 12 });
  await expect.poll(() => lines()[2]).toBe("- [ ] 要能免費取消");
});

describe("while tasks cannot be changed", () => {
  const newer = () => JSON.stringify({ version: 2, tasks: plan() });

  test("a task opens to be read: neither its title nor its description takes text", async () => {
    await openAppOn(vaultOf({ [TASKS]: newer() }));
    await expect.poll(taskTitles).toContain("訂旅館");
    await userEvent.click(titleOf("訂旅館"));
    await expect.element(titleBox()).toHaveAttribute("readonly");
    await expect.element(description()).toHaveAttribute("aria-readonly", "true");
    const before = text();
    const mark = description().element().querySelectorAll(".kushi-task-mark")[0];
    const { right, top, height } = (mark ?? panic("no box")).getBoundingClientRect();
    await mouse.click(right - 5, top + height / 2);
    await userEvent.click(description());
    await userEvent.keyboard("字{Enter}{Backspace}");
    expect(text()).toBe(before);
    await userEvent.keyboard("{Escape}");
    await closed();
  });

  test("become so meanwhile, what is typed stays, to be copied; Esc in the title gives it up", async () => {
    const { vault } = await openTasks(plan());
    await write("繳電話費", "月底前");
    vault.writeOutside(TASKS, newer());
    comeBack();
    await expect.element(description()).toHaveAttribute("aria-readonly", "true");
    await userEvent.keyboard("字{Escape}");
    await expect.element(description()).toBeVisible();
    expect(text()).toBe("月底前");
    // Another one does not take its place: what is typed would be gone.
    await userEvent.click(titleOf("還書"));
    expect(text()).toBe("月底前");
    let copied: string | undefined;
    const onCopy = (event: ClipboardEvent) => {
      copied = event.clipboardData?.getData("text/plain");
    };
    document.addEventListener("copy", onCopy);
    await withClipboard(async () => {
      await userEvent.click(description());
      await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
      await userEvent.copy();
    });
    document.removeEventListener("copy", onCopy);
    expect(copied).toBe("月底前");
    await userEvent.click(titleBox());
    await userEvent.keyboard("{Escape}");
    await closed();
  });

  test("nor does a link in it open another page, which would lose what is typed", async () => {
    const { vault, router } = await openTasks([storedTask("甲", { description: "[[想法]]" })]);
    await write("甲", "{Enter}好");
    vault.writeOutside(TASKS, newer());
    comeBack();
    await expect.element(description()).toHaveAttribute("aria-readonly", "true");
    await userEvent.click(description().getByText("想法"), { modifiers: ["ControlOrMeta"] });
    await frame();
    expect(router.state.location.pathname).toBe("/tasks");
    expect(lines()[1]).toBe("好");
  });
});
