// A task opened from 一週 on a computer: over the page, laid out as a note (任務的對話框, docs/design-system.md).
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  addressOf,
  comeBack,
  runInPalette,
  showOnComputer,
  showOnPhone,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  vaultOf,
} from "./tasks/testing.ts";
import { clickBeside } from "./panes-testing.ts";
import { commit, compose, frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";

beforeEach(() => showOnComputer());
afterEach(async () => {
  unmountApps();
  vi.restoreAllMocks();
  await showOnComputer();
});

const plan = (): readonly StoredTask[] => [
  { ...storedTask("去旅行", { day: "2026-12-22" }), id: "trip" },
  { ...storedTask("訂旅館 #旅行", { day: "2026-12-24", parent: "trip" }), id: "hotel" },
  { ...storedTask("買票", { parent: "trip" }), id: "ticket" },
  {
    ...storedTask("搬家", { day: "2026-12-25", folder: "專案/搬家" }),
    id: "move",
  },
];
const open = async (
  tasks: readonly StoredTask[] | string = plan(),
  files: Readonly<Record<string, string>> = { "專案/搬家/README.md": "找房子\n" },
) => {
  await mouse.move(0, 0);
  return openAppOn(
    vaultOf({ [TASKS]: typeof tasks === "string" ? tasks : tasksFileText(tasks), ...files }),
    "/week/2026-12-23",
  );
};

const dialog = () => page.getByRole("dialog");
const heading = (name: string) => dialog().getByRole("heading", { name, level: 1 });
const titleBox = () => dialog().getByRole("textbox", { name: "任務的標題" });
const description = () => dialog().getByRole("textbox", { name: "說明" });
/** Its own ⋯: the subtasks have one each in their rows. */
const menuButton = () => dialog().getByRole("button", { name: "這個任務的選單" }).first();
const parent = (name: string) =>
  dialog().getByRole("button", { name: new RegExp(`^屬於「${name}」`) });
const inWeek = (title: string) => page.getByRole("button", { name: new RegExp(`^${title}`) });
const dayWith = (title: string): string | null | undefined =>
  Array.from(document.querySelectorAll(".week-day"))
    .find((day) =>
      Array.from(day.querySelectorAll(".task-title")).some((one) => one.textContent === title),
    )
    ?.querySelector("h2 a")
    ?.getAttribute("aria-label");
const isOpen = () => document.querySelector("dialog[open]") !== null;
const focusIsBehind = () =>
  isOpen() && document.activeElement?.closest("dialog") === null
    ? document.activeElement !== document.body
    : false;

test("opens over the week as a note, the focus on its title and nothing to type in yet", async () => {
  const { router } = await open();
  await userEvent.click(inWeek("訂旅館"));
  await expect.element(heading("訂旅館")).toHaveFocus();
  await expect.element(titleBox()).not.toBeInTheDocument();
  await expect.element(parent("去旅行")).toBeVisible();
  await expect.element(dialog().getByRole("button", { name: /旅行，改標籤/u })).toBeVisible();
  const text = description().element();
  expect(getComputedStyle(text).fontSize).toBe("16px");
  expect(addressOf(router)).toBe("/week/2026-12-23");
  const box = dialog().element().getBoundingClientRect();
  expect(box.width).toBe(720);
  expect(box.bottom).toBeLessThanOrEqual(innerHeight);
});

test("with the keys alone: opened, changed and closed, the focus back on the task", async () => {
  const { vault, clock } = await open();
  await expect.element(inWeek("訂旅館")).toBeVisible();
  inWeek("訂旅館").element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(heading("訂旅館")).toHaveFocus();
  await userEvent.keyboard("{Tab}{Enter}");
  await expect.element(titleBox()).toHaveFocus();
  await userEvent.keyboard("兩晚{Tab}靠車站");
  expect(focusIsBehind()).toBe(false);
  await userEvent.keyboard("{Escape}");
  // The typing is over, and the dialog still there.
  await expect.element(heading("訂旅館兩晚")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(isOpen).toBe(false);
  await expect.element(inWeek("訂旅館兩晚")).toHaveFocus();
  clock.advance(1000);
  await expect
    .poll(() => changesOf(vault, "訂旅館 #旅行"))
    .toEqual([{ title: "訂旅館兩晚 #旅行", description: "靠車站" }]);
});

describe("closed while typing", () => {
  test.each(["×", "outside"])("by %s: both are kept, in one change", async (how) => {
    const { vault, clock } = await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(heading("訂旅館").getByRole("button"));
    await userEvent.keyboard("兩晚");
    await userEvent.click(description());
    await userEvent.keyboard("靠車站");
    if (how === "×") await userEvent.click(dialog().getByRole("button", { name: "關閉" }));
    else await mouse.click(20, 400);
    await expect.poll(isOpen).toBe(false);
    await expect.element(inWeek("訂旅館兩晚")).toHaveFocus();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "訂旅館 #旅行"))
      .toEqual([{ title: "訂旅館兩晚 #旅行", description: "靠車站" }]);
  });

  test("a press that began in the text and ended outside does not close it", async () => {
    await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(description());
    await userEvent.keyboard("靠車站");
    const { left, top } = description().element().getBoundingClientRect();
    await mouse.drag({ x: left + 60, y: top + 10 }, { x: 10, y: 400 });
    await frame();
    expect(isOpen()).toBe(true);
    await expect.element(description()).toHaveTextContent("靠車站");
  });

  test("what cannot be kept, the tasks being off, is there again", async () => {
    const { vault } = await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(description());
    await userEvent.keyboard("靠車站");
    vault.writeOutside(TASKS, JSON.stringify({ version: 2, tasks: plan() }));
    comeBack();
    await expect.element(page.getByRole("main").getByRole("alert").first()).toBeInTheDocument();
    await userEvent.click(dialog().getByRole("button", { name: "關閉" }));
    await expect.poll(isOpen).toBe(false);
    vault.writeOutside(TASKS, tasksFileText(plan()));
    comeBack();
    await expect.element(page.getByRole("checkbox", { name: "訂旅館" })).toBeVisible();
    await userEvent.click(inWeek("訂旅館"));
    await expect.element(description()).toHaveTextContent("靠車站");
  });

  test.runIf(inChromium)("Esc in the middle of a word only drops the word", async () => {
    await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(description());
    await compose("ㄎㄠ");
    description()
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
      );
    await frame();
    expect(isOpen()).toBe(true);
    await commit("靠");
    await expect.element(description()).toHaveFocus();
    await expect.element(description()).toHaveTextContent("靠");
  });

  test("Esc closes the tags listed, then the menu open, before anything else", async () => {
    await open();
    await userEvent.click(inWeek("去旅行"));
    await userEvent.click(heading("去旅行").getByRole("button"));
    await userEvent.keyboard(" #");
    const tags = () => document.querySelector(".tag-suggestions");
    await expect.poll(tags).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(tags).toBeNull();
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("{Backspace}{Backspace}{Enter}");
    await userEvent.click(menuButton());
    await expect.element(page.getByRole("menuitem", { name: "刪除" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menuitem", { name: "刪除" })).not.toBeInTheDocument();
    expect(isOpen()).toBe(true);
  });
});

describe("changed in it", () => {
  test("another day, its box and a tag show in the week at once; closed, the focus is on it there", async () => {
    await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(dialog().getByRole("button", { name: /的日期/u }));
    await userEvent.click(page.getByRole("menuitem", { name: /^今天/u }));
    await expect.poll(() => dayWith("訂旅館")).toBe("週三 12/23");
    expect(isOpen()).toBe(true);
    expect(focusIsBehind()).toBe(false);
    await userEvent.click(dialog().getByRole("checkbox", { name: "訂旅館" }));
    await expect
      .poll(() => document.querySelector(".week-day .task-row[data-task-state='done']"))
      .not.toBeNull();
    expect(isOpen()).toBe(true);
    await userEvent.click(dialog().getByRole("button", { name: "關閉" }));
    await expect.element(inWeek("訂旅館")).toHaveFocus();
  });

  test("put on another week, closed, the focus is on the week's heading", async () => {
    await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(dialog().getByRole("button", { name: /的日期/u }));
    await userEvent.click(page.getByRole("menuitem", { name: /^下週一/u }));
    await expect.poll(() => dayWith("訂旅館")).toBeUndefined();
    await userEvent.keyboard("{Escape}");
    await expect.poll(isOpen).toBe(false);
    await expect.element(page.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  test("a subtask, and where it belongs, take its place, what is half typed kept first", async () => {
    const { vault, clock } = await open();
    await userEvent.click(inWeek("去旅行"));
    await userEvent.click(heading("去旅行").getByRole("button"));
    await userEvent.keyboard("三天");
    await userEvent.click(dialog().getByRole("button", { name: /^買票/u }));
    await expect.element(heading("買票")).toHaveFocus();
    await userEvent.click(parent("去旅行三天"));
    await expect.element(heading("去旅行三天")).toHaveFocus();
    await userEvent.click(dialog().getByRole("textbox", { name: "新增子任務" }));
    await userEvent.keyboard("換日幣{Enter}");
    await expect.element(dialog().getByRole("button", { name: /^換日幣/u })).toBeVisible();
    clock.advance(1000);
    await expect
      .poll(() => storedFile(vault).tasks.map(({ title }) => title))
      .toEqual(["去旅行三天", "訂旅館 #旅行", "買票", "搬家", "換日幣"]);
  });

  test("刪除 closes it, and can be undone", async () => {
    await open();
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(menuButton());
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.poll(isOpen).toBe(false);
    await expect.poll(() => dayWith("訂旅館")).toBeUndefined();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(() => dayWith("訂旅館")).toBe("週四 12/24");
  });
});

describe("with something else on the page", () => {
  test("a subtask deleted in it can be undone without closing it", async () => {
    await open();
    await userEvent.click(inWeek("去旅行"));
    const ticket = () => dialog().getByRole("button", { name: /^買票/u });
    await userEvent.click(dialog().getByRole("button", { name: "這個任務的選單" }).last());
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    await expect.element(ticket()).not.toBeInTheDocument();
    // The page has it too, under the dialog.
    await userEvent.click(dialog().getByRole("button", { name: "復原" }));
    await expect.element(ticket()).toBeVisible();
    expect(isOpen()).toBe(true);
  });

  test("the browser's back to another week takes it along, what is typed kept", async () => {
    const { router, vault, clock } = await open();
    await expect.element(inWeek("訂旅館")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "上一週" }));
    await expect.poll(() => addressOf(router)).toBe("/week/2026-12-16");
    await runInPalette("一週");
    await expect.poll(() => addressOf(router)).toBe("/week/2026-12-23");
    await userEvent.click(inWeek("訂旅館"));
    await userEvent.click(heading("訂旅館").getByRole("button"));
    await userEvent.keyboard("兩晚");
    router.history.back();
    await expect.poll(isOpen).toBe(false);
    expect(addressOf(router)).toBe("/week/2026-12-16");
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "訂旅館 #旅行"))
      .toEqual([{ title: "訂旅館兩晚 #旅行" }]);
    router.history.forward();
    await expect.poll(() => addressOf(router)).toBe("/week/2026-12-23");
    expect(isOpen()).toBe(false);
  });

  test("a pane opened beside from it is not left behind it", async () => {
    await open();
    await userEvent.click(inWeek("搬家"));
    await clickBeside(dialog().getByRole("button", { name: "打開主筆記" }));
    await expect.poll(() => document.querySelectorAll(".pane").length).toBe(2);
    await expect.poll(isOpen).toBe(false);
  });

  test("changed on another device, it shows at once, but not over what is typed", async () => {
    const { vault } = await open();
    const write = (text: string, id: string, at: string) => {
      vault.writeOutside(
        TASKS,
        tasksFileText(
          storedFile(vault).tasks.map((task) =>
            task.id === "hotel"
              ? {
                  ...task,
                  description: text,
                  changes: [...task.changes, { id, at, set: { description: text } }],
                }
              : task,
          ),
        ),
      );
      comeBack();
    };
    await userEvent.click(inWeek("訂旅館"));
    write("靠車站", "there-1", "2026-12-22T01:00:00.000Z");
    await expect.element(description()).toHaveTextContent("靠車站");
    await userEvent.click(heading("訂旅館").getByRole("button"));
    await userEvent.keyboard("一間");
    const reads = vi.spyOn(vault, "readNote");
    write("靠海邊", "there-2", "2026-12-22T02:00:00.000Z");
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await frame();
    await expect.element(titleBox()).toHaveValue("訂旅館一間");
    await userEvent.keyboard("{Enter}");
    await expect.element(description()).toHaveTextContent("靠海邊");
    await expect.element(heading("訂旅館一間")).toBeVisible();
  });
});

test("one linked to a folder has the way to its main note, which opens in this pane", async () => {
  const { router } = await open();
  await userEvent.click(inWeek("搬家"));
  await expect.element(heading("搬家")).toHaveFocus();
  await expect.element(description()).not.toBeInTheDocument();
  await userEvent.click(dialog().getByRole("button", { name: "打開主筆記" }));
  await expect.poll(() => addressOf(router)).toBe("/n/專案/搬家/README.md");
  expect(isOpen()).toBe(false);
});

test("linked to a folder in it, it stays, with the way to the main note", async () => {
  const { router } = await open(plan(), { "專案/搬家/README.md": "", "旅行/README.md": "" });
  await userEvent.click(inWeek("去旅行"));
  await userEvent.click(menuButton());
  await userEvent.click(page.getByRole("menuitem", { name: "連結目錄…" }));
  await userEvent.click(page.getByRole("button", { name: "選已有的目錄…" }));
  await userEvent.click(page.getByRole("option", { name: /^旅行/u }));
  await expect.element(dialog().getByRole("button", { name: "打開主筆記" })).toBeVisible();
  expect(addressOf(router)).toBe("/week/2026-12-23");
});

test("while the tasks cannot be changed it is only read, and says why", async () => {
  await open(JSON.stringify({ version: 2, tasks: plan() }));
  await userEvent.click(inWeek("訂旅館"));
  await expect.element(heading("訂旅館")).toHaveFocus();
  await expect.element(dialog().getByRole("alert")).toMatchTextContent(/較新版本/u);
  expect(heading("訂旅館").getByRole("button").query()).toBeNull();
  expect(dialog().getByRole("checkbox").query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await expect.element(inWeek("訂旅館")).toHaveFocus();
});

test("deleted on another device, it says so, and closes", async () => {
  const { vault } = await open();
  await userEvent.click(inWeek("訂旅館"));
  await expect.element(heading("訂旅館")).toHaveFocus();
  vault.writeOutside(
    TASKS,
    tasksFileText(
      storedFile(vault).tasks.map((task) =>
        task.id === "hotel"
          ? {
              ...task,
              changes: [
                ...task.changes,
                { id: "gone", at: "2026-12-22T01:00:00.000Z", set: { deleted: true } },
              ],
            }
          : task,
      ),
    ),
  );
  comeBack();
  await expect.element(heading("這個任務已經不在了")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(isOpen).toBe(false);
  await expect.element(page.getByRole("heading", { level: 1 })).toHaveFocus();
});

test("as the window gets narrow, it goes on on its page with what is typed; ‹ goes back to the week", async () => {
  const { router } = await open();
  await userEvent.click(inWeek("訂旅館"));
  await userEvent.click(heading("訂旅館").getByRole("button"));
  await userEvent.keyboard("兩晚");
  await userEvent.click(description());
  await userEvent.keyboard("靠車站");
  await showOnPhone();
  await expect.poll(() => addressOf(router)).toBe("/tasks/hotel");
  await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveValue("訂旅館兩晚");
  await expect.element(page.getByRole("textbox", { name: "說明" })).toHaveTextContent("靠車站");
  expect(document.querySelector(".task-dialog")).toBeNull();
  await userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
  await expect.poll(() => addressOf(router)).toBe("/week/2026-12-23");
  await expect.element(inWeek("訂旅館兩晚")).toHaveFocus();
});

test("in the list and a daily note a task still opens in its place", async () => {
  const { router } = await open();
  await userEvent.click(page.getByRole("link", { name: "任務", exact: true }));
  await expect.poll(() => addressOf(router)).toBe("/tasks");
  await userEvent.click(inWeek("去旅行"));
  await expect.element(page.getByRole("textbox", { name: "任務的標題" })).toHaveFocus();
  expect(isOpen()).toBe(false);
  expect(document.querySelector(".task-row[data-expanded]") ?? panic("no open row")).toBeTruthy();
});
