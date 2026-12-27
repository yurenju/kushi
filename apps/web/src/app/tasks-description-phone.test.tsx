// A task's description (說明) in the phone layout, on the task's own page (任務內頁).
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium } from "../editor/view/testing.ts";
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
  touchTap,
  unmountApps,
} from "./testing.tsx";
import { compose } from "./typing-testing.ts";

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
const heading = () => page.getByRole("heading", { level: 1 });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const description = () => page.getByRole("textbox", { name: "說明" });
const text = () => description().element().textContent;
/** Puts the keyboard away, as a tap on nothing does: the top bar, gone while typing, is back. */
const stopTyping = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};
const goBack = async () => {
  stopTyping();
  await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
};
const taskOf = (title: string) =>
  page.getByRole("listitem").filter({ hasText: title }).getByRole("button");
const open = async (title: string) => {
  await userEvent.click(taskOf(title));
  await expect.element(heading().getByRole("button", { name: title })).toBeVisible();
};
/** Types at the end of the title, and then of the description. */
const typeBoth = async (title: string, typed: string) => {
  await userEvent.click(heading());
  await userEvent.keyboard(`{End}${title}`);
  await userEvent.click(description());
  await userEvent.keyboard(`{ControlOrMeta>}{End}{/ControlOrMeta}${typed}`);
};
test("code in it is as large as in a note", async () => {
  await openTasks([
    storedTask("訂旅館", { day: "2026-12-23", description: "靠車站\n```\ntea\n```" }),
  ]);
  await open("訂旅館");
  const code = description().element().querySelector('[data-kind="code-block"]');
  expect(getComputedStyle(description().element()).fontSize).toBe("18px");
  expect(getComputedStyle(code ?? panic("no code")).fontSize).toBe("15.75px");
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
    ["‹", [BOTH]],
    ["the system's back", [BOTH]],
    ["Esc in the description", [BOTH]],
    ["another day", [BOTH, { day: "2026-12-24" }]],
    ["標成已取消", [BOTH, { status: "cancelled" }]],
  ])("%s", async (how, changes) => {
    const { vault, clock, router } = await openTasks();
    await open("繳電話費");
    await typeBoth("和網路費", "月底前");
    if (how === "‹") await goBack();
    if (how === "the system's back") router.history.back();
    if (how === "Esc in the description") await userEvent.keyboard("{Escape}");
    if (how === "another day") {
      await userEvent.click(page.getByRole("button", { name: /的日期$/ }));
      await userEvent.click(page.getByRole("dialog").getByRole("button", { name: "明天" }));
    }
    if (how === "標成已取消") {
      stopTyping();
      await userEvent.click(page.getByRole("button", { name: "這個任務的選單" }));
      await userEvent.click(page.getByRole("menuitem", { name: "標成已取消" }));
    }
    await expect.element(titleBox()).not.toBeInTheDocument();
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
  await expect.element(titleBox()).not.toBeInTheDocument();
  await expect.element(heading()).toHaveTextContent("繳電話費");
  clock.advance(1000);
  await expect.poll(() => changesOf(vault, "繳電話費")).toEqual([{ description: "月底前" }]);
});

test("in a long one, the caret stays over the keyboard as it is typed in", async () => {
  const caret = () =>
    document.querySelector(".task-text .kushi-caret")?.getBoundingClientRect() ?? panic("no caret");
  await openTasks([storedTask("甲", { description: LONG })]);
  await open("甲");
  await userEvent.click(description().getByText("第 12 行"));
  await showKeyboard(420);
  await expect.poll(() => caret().bottom).toBeLessThanOrEqual(420);
  expect(caret().top).toBeGreaterThanOrEqual(0);
  await userEvent.keyboard("{ControlOrMeta>}{End}{/ControlOrMeta}{Enter}最後");
  await expect.poll(() => caret().bottom).toBeLessThanOrEqual(420);
  expect(caret().top).toBeGreaterThanOrEqual(0);
  expect(window.scrollY).toBeGreaterThan(300);
});

// Touches over CDP: only Chromium.
test.runIf(inChromium)("a tap in it puts the caret there", async () => {
  await openTasks([storedTask("訂旅館", { description: "靠車站，兩張床" })]);
  await open("訂旅館");
  const { left, top, height } = description()
    .getByText("靠車站，兩張床")
    .element()
    .getBoundingClientRect();
  await touchTap({ x: left + 55, y: top + height / 2 });
  await expect.element(description()).toHaveFocus();
  await expect.element(titleBox()).toBeVisible();
  await userEvent.keyboard("旁");
  expect(text()).toBe("靠車站旁，兩張床");
});

test("the window crossing 720px, both go on in the row, and back, the caret after what is typed", async () => {
  const { vault, clock } = await openTasks();
  await open("繳電話費");
  await typeBoth("和網路費", "月底");
  await showOnComputer();
  await expect.element(page.getByRole("button", { name: /^訂旅館/ })).toBeVisible();
  await expect.element(titleBox()).toHaveValue("繳電話費和網路費");
  await expect.element(description()).toHaveFocus();
  await userEvent.keyboard("前");
  expect(text()).toBe("月底前");
  await showOnPhone();
  await expect.element(heading()).toBeVisible();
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
  await userEvent.click(taskOf("甲"));
  await expect.element(heading()).toHaveTextContent("甲");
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
  await goBack();
  await expect.element(heading()).toHaveTextContent("任務");

  vault.writeOutside(TASKS, before);
  comeBack();
  await expect.poll(taskTitles).toEqual(["訂旅館", "繳電話費"]);
  await userEvent.click(taskOf("繳電話費"));
  await expect.element(titleBox()).toHaveValue("繳電話費和網路費");
  expect(text()).toBe("月底前");
  await goBack();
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
  // Until the page is another, what is composed next would take the place of this in the old one.
  await expect.element(page.getByRole("button", { name: /^訂旅館/ })).toBeVisible();
  await expect.element(description()).toHaveFocus();
  await expect.poll(text).toBe("月底前");
  await compose("繳");
  await showOnPhone();
  await expect.element(page.getByRole("button", { name: /^訂旅館/ })).not.toBeInTheDocument();
  await expect.poll(text).toBe("月底前繳");
});
