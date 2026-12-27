// A task's description (說明) in the phone layout's 「編輯任務」.
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  changesOf,
  openAppOn,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import {
  comeBack,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  touchDrag,
  touchTap,
  unmountApps,
} from "./testing.tsx";
import { compose, frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const LONG = Array.from({ length: 60 }, (_, index) => `第 ${index + 1} 行`).join("\n");

beforeEach(() => showOnPhone());
afterEach(unmountApps);

const openTasks = async (
  tasks: readonly StoredTask[] = [
    storedTask("訂旅館", { day: "2026-12-23", description: "靠車站" }),
    storedTask("繳電話費", { day: "2026-12-23" }),
  ],
  file = tasksFileText(tasks),
) => {
  const app = await openAppOn(vaultOf({ [TASKS]: file, "想法.md": "# 想法\n" }));
  await expect.poll(taskTitles).toHaveLength(tasks.length);
  return app;
};
const sheet = () => page.getByRole("dialog", { name: "編輯任務" });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const description = () => page.getByRole("textbox", { name: "說明" });
const text = () => description().element().textContent;
const body = () => document.querySelector(".bottom-sheet-body") ?? panic("no sheet");
const taskOf = (title: string) =>
  page.getByRole("listitem").filter({ hasText: title }).getByRole("button");
const open = async (title: string) => {
  await userEvent.click(taskOf(title));
  await expect.element(sheet()).toBeVisible();
};
/** Types at the end of the title, and then of the description. */
const typeBoth = async (title: string, typed: string) => {
  await userEvent.click(titleBox());
  await userEvent.keyboard(`{End}${title}`);
  await userEvent.click(description());
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${typed}`);
};
const middleOf = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
};

test("it is between the title and the days, and no keyboard comes up as the sheet opens", async () => {
  await openTasks();
  await open("訂旅館");
  expect(text()).toBe("靠車站");
  expect(document.activeElement?.className).toBe("task-sheet");
  const [title, own, day] = [
    titleBox(),
    description(),
    sheet().getByRole("button", { name: "明天" }),
  ].map((part) => part.element().getBoundingClientRect());
  expect(own?.top).toBeGreaterThanOrEqual(title?.bottom ?? Infinity);
  expect(day?.top).toBeGreaterThanOrEqual(own?.bottom ?? Infinity);
});

test("its text is the size of the title's, code in it no larger, whatever a note's is", async () => {
  await openTasks([
    storedTask("訂旅館", { day: "2026-12-23", description: "靠車站\n```\ntea\n```" }),
  ]);
  await open("訂旅館");
  const sizeOf = (element: Element) => getComputedStyle(element).fontSize;
  const code = description().element().querySelector('[data-kind="code-block"]');
  expect(sizeOf(titleBox().element())).toBe("16px");
  expect(sizeOf(description().element())).toBe("16px");
  expect(sizeOf(code ?? panic("no code"))).toBe("14px");
});

test("the list has the mark after the title of a task that has one", async () => {
  await openTasks();
  await expect.element(taskOf("訂旅館").getByRole("img", { name: "有說明" })).toBeVisible();
  await expect
    .element(taskOf("繳電話費").getByRole("img", { name: "有說明" }))
    .not.toBeInTheDocument();
});

describe("title and description are kept in one change before", () => {
  const BOTH = { title: "繳電話費和網路費", description: "月底前" };
  test.each([
    ["a drag down", [BOTH]],
    ["a tap outside", [BOTH]],
    ["the system's back", [BOTH]],
    ["Esc in the description", [BOTH]],
    ["another day", [BOTH, { day: "2026-12-24" }]],
    ["標成已取消", [BOTH, { status: "cancelled" }]],
  ])("%s", async (how, changes) => {
    const { vault, clock, router } = await openTasks();
    await open("繳電話費");
    await typeBoth("和網路費", "月底前");
    const { top } = sheet().element().getBoundingClientRect();
    if (how === "a drag down") {
      const bottom = window.innerHeight - 4;
      await mouse.move(200, top + 10);
      await mouse.down(200, top + 10);
      await mouse.move(200, top + 80);
      await mouse.move(200, bottom);
      await mouse.up(200, bottom);
    }
    if (how === "a tap outside") await mouse.click(200, top - 40);
    if (how === "the system's back") router.history.back();
    if (how === "Esc in the description") await userEvent.keyboard("{Escape}");
    if (how === "another day") await userEvent.click(sheet().getByRole("button", { name: "明天" }));
    if (how === "標成已取消") {
      await userEvent.click(sheet().getByRole("menuitem", { name: "標成已取消" }));
    }
    // Once it is drawn no more: the dialog closes a little earlier.
    await expect.poll(() => document.querySelector(".task-sheet")).toBe(null);
    clock.advance(1000);
    await expect.poll(() => changesOf(vault, "繳電話費")).toEqual(changes);
  });
});

test("Esc in the title gives up the title only", async () => {
  const { vault, clock } = await openTasks();
  await open("繳電話費");
  await typeBoth("和網路費", "月底前");
  await userEvent.click(titleBox());
  await userEvent.keyboard("{Escape}");
  await expect.element(sheet()).not.toBeInTheDocument();
  clock.advance(1000);
  await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底前" }]);
});

describe("a long one", () => {
  const caret = () =>
    document.querySelector(".bottom-sheet .kushi-caret")?.getBoundingClientRect() ??
    panic("no caret");

  test("scrolls in the sheet, the caret staying over the keyboard as it is typed in", async () => {
    await openTasks([storedTask("甲", { description: LONG })]);
    await open("甲");
    expect(body().scrollHeight).toBeGreaterThan(body().clientHeight);
    await userEvent.click(description().getByText("第 12 行"));
    await showKeyboard(420);
    await expect.poll(() => caret().bottom).toBeLessThanOrEqual(420);
    expect(caret().top).toBeGreaterThanOrEqual(body().getBoundingClientRect().top);
    await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}最後");
    await expect.poll(() => caret().bottom).toBeLessThanOrEqual(420);
    expect(caret().top).toBeGreaterThanOrEqual(body().getBoundingClientRect().top);
    expect(window.scrollY).toBe(0);
  });

  // Touches over CDP: only Chromium.
  test.runIf(inChromium)(
    "a finger scrolls it; down from the top, it does not take the sheet along",
    async () => {
      await openTasks([storedTask("甲", { description: LONG })]);
      await open("甲");
      await frame();
      const { x, y } = middleOf(body());
      await touchDrag({ x, y }, { x, y: y - 200 });
      await expect.poll(() => body().scrollTop).toBeGreaterThan(50);
      body().scrollTop = 0;
      await frame();
      await touchDrag({ x, y }, { x, y: y + 300 });
      await expect.element(sheet()).toBeVisible();
      expect(text()).toContain("第 1 行");
    },
  );
});

test.runIf(inChromium)("a tap in it puts the caret there; the sheet stays", async () => {
  await openTasks();
  await open("訂旅館");
  await touchTap(middleOf(description().getByText("靠車站").element()));
  await expect.element(description()).toHaveFocus();
  await expect.element(sheet()).toBeVisible();
});

test("the window crossing 720px, both go on in the row, and back, the caret after what is typed", async () => {
  const { vault, clock } = await openTasks();
  await open("繳電話費");
  await typeBoth("和網路費", "月底");
  await showOnComputer();
  await expect.element(sheet()).not.toBeInTheDocument();
  await expect.element(titleBox()).toHaveValue("繳電話費和網路費");
  await expect.element(description()).toHaveFocus();
  await userEvent.keyboard("前");
  expect(text()).toBe("月底前");
  await showOnPhone();
  await expect.element(sheet()).toBeVisible();
  await expect.element(description()).toHaveFocus();
  await userEvent.keyboard("繳");
  expect(text()).toBe("月底前繳");
  clock.advance(1000);
  expect(changesOf(vault, "繳電話費")).toEqual([]);
  await userEvent.keyboard("{Escape}");
  clock.advance(1000);
  await expect
    .poll(() => changesOf(vault, "繳電話費"))
    .toEqual([{ title: "繳電話費和網路費", description: "月底前繳" }]);
});

test("while tasks cannot be changed, it can only be read", async () => {
  const task = storedTask("甲", { description: "靠車站" });
  await openTasks([task], JSON.stringify({ version: 2, tasks: [task] }));
  await open("甲");
  await expect.element(description()).toHaveAttribute("aria-readonly", "true");
  await userEvent.click(description());
  await userEvent.keyboard("字");
  expect(text()).toBe("靠車站");
});

test("become so while it is typed in, what is typed is there again when the task is next opened", async () => {
  const { vault, clock } = await openTasks();
  await open("繳電話費");
  await typeBoth("和網路費", "月底前");
  const read = await vault.readNote(notePath(TASKS));
  const before = read._tag === "Ok" ? read.value.text : panic("no tasks file");
  vault.writeOutside(TASKS, JSON.stringify({ version: 2, tasks: [] }));
  comeBack();
  await expect.element(description()).toHaveAttribute("aria-readonly", "true");
  await mouse.click(200, sheet().element().getBoundingClientRect().top - 40);
  await expect.poll(() => document.querySelector(".task-sheet")).toBe(null);

  vault.writeOutside(TASKS, before);
  comeBack();
  await expect.poll(taskTitles).toEqual(["訂旅館", "繳電話費"]);
  await open("繳電話費");
  await expect.element(titleBox()).toHaveValue("繳電話費和網路費");
  expect(text()).toBe("月底前");
  await userEvent.keyboard("{Escape}");
  clock.advance(1000);
  await expect
    .poll(() => changesOf(vault, "繳電話費"))
    .toEqual([{ title: "繳電話費和網路費", description: "月底前" }]);
});

// A composition over CDP (docs/agents/editor-input.md): only Chromium.
test.runIf(inChromium)("a word half composed goes along as the window crosses 720px", async () => {
  await openTasks();
  await open("繳電話費");
  await typeBoth("", "月底");
  await compose("前");
  await showOnComputer();
  await expect.element(sheet()).not.toBeInTheDocument();
  expect(text()).toBe("月底前");
  await compose("繳");
  await showOnPhone();
  await expect.element(sheet()).toBeVisible();
  expect(text()).toBe("月底前繳");
});
