import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { inChromium, mouse } from "../editor/view/testing.ts";
import {
  addressOf,
  canBeTapped,
  comeBack,
  emulateTouchScreen,
  showKeyboard,
  showOnComputer,
  showOnPhone,
  showSafeAreas,
  textsOf,
  touchDrag,
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  finishedTasks,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  taskGroups,
  tasksFileText,
  taskTitles,
} from "./tasks/testing.ts";
import { compose, frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const NEWER = JSON.stringify({ version: 2, tasks: [storedTask("訂旅館")] });

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

/** Opens the app at `path` on a vault of these tasks and as many notes as `notes`. */
const openApp = async (tasks: readonly StoredTask[] | string, path = "/tasks", notes = 1) => {
  const names = Array.from({ length: notes }, (_, index) => `筆記${index + 1}號.md`);
  const app = await openAppOn(
    createMemoryVault({
      name: "筆記庫",
      files: {
        ...Object.fromEntries(names.map((name) => [name, "# 想法\n"])),
        [TASKS]: typeof tasks === "string" ? tasks : tasksFileText(tasks),
      },
    }),
    path,
  );
  if (path === "/tasks") await expect.element(plus()).toBeVisible();
  return app;
};

const plan = () => [
  storedTask("回覆確認信", { day: "2026-12-21" }),
  storedTask("列打包清單", { day: "2026-12-23" }),
  storedTask("確認燈光", { day: "2026-12-28" }),
];

const plus = () => page.getByRole("button", { name: "新增任務", exact: true });
const addSheet = () => page.getByRole("dialog", { name: "新增任務" });
const addBox = () => addSheet().getByRole("textbox", { name: "新增任務" });
const addButton = () => addSheet().getByRole("button", { name: "新增", exact: true });
const heading = () => page.getByRole("heading", { level: 1 });
const goBack = () => userEvent.click(page.getByRole("button", { name: "返回", exact: true }));
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const rowOf = (title: string) => page.getByRole("listitem").filter({ hasText: title });
/** What opens the task `title`: its title, with its day under it. */
const taskOf = (title: string) => rowOf(title).getByRole("button");
const checkOf = (title: string) => page.getByRole("checkbox", { name: title });
/** Why tasks cannot be changed, as the open sheet, or the page with none, says it. */
const why = () =>
  document.querySelector(
    `${document.querySelector("dialog[open]") ? "dialog[open]" : "main"} [role=alert]`,
  )?.textContent ?? "";
const undo = () => page.getByRole("button", { name: "復原" });
const boxOf = (target: { element: () => Element }) => target.element().getBoundingClientRect();

const rows = () => taskGroups().map(([name, , tasks]) => [name, tasks]);
const stored = (vault: MemoryVault) =>
  storedFile(vault).tasks.map(({ title, day }) => [title, day]);
const openAdd = async (text = "") => {
  await userEvent.click(plus());
  await expect.element(addBox()).toHaveFocus();
  if (text !== "") await userEvent.keyboard(text);
};
const openEdit = async (title: string) => {
  await userEvent.click(taskOf(title));
  await expect.element(heading().getByRole("button", { name: title })).toBeVisible();
};
/** Puts the caret at the end of the title on the task's page, and types. */
const typeTitle = async (text: string) => {
  await userEvent.click(heading());
  await userEvent.keyboard(`{End}${text}`);
};

const noSidewaysScroll = () => expect(document.documentElement.scrollWidth).toBe(window.innerWidth);

const daySheet = () => page.getByRole("dialog", { name: "排日期" });
const chooseDay = async (name: string) => {
  await userEvent.click(page.getByRole("button", { name: /的日期$/ }));
  await userEvent.click(daySheet().getByRole("button", { name, exact: true }));
};
const chooseAction = async (name: string) => {
  await userEvent.click(page.getByRole("button", { name: "更多" }));
  await userEvent.click(page.getByRole("menuitem", { name }));
};

/** Each way a sheet is closed without choosing anything in it. */
const WAYS_OUT = ["a drag down", "a tap outside", "the system's back"] as const;
const leave = async (
  how: (typeof WAYS_OUT)[number],
  router: Awaited<ReturnType<typeof openApp>>["router"],
) => {
  const { top } = boxOf(page.getByRole("dialog"));
  if (how === "the system's back") router.history.back();
  if (how === "a tap outside") await mouse.click(200, top - 40);
  if (how === "a drag down") {
    await mouse.move(200, top + 10);
    await mouse.down(200, top + 10);
    await mouse.move(200, top + 80);
    // Let go inside the window: Firefox does not tell the page of a release below it.
    const bottom = Math.min(top + 260, window.innerHeight - 4);
    await mouse.move(200, bottom);
    await mouse.up(200, bottom);
  }
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
};

describe("getting to the task page", () => {
  const entry = () =>
    page.getByRole("navigation", { name: "主要按鈕" }).getByRole("link", { name: "任務" });
  const scroller = () =>
    document.querySelector('nav[aria-label="筆記清單"]')?.parentElement ?? panic("no list");

  test.each(["‹", "the system's back"])(
    "任務 under the list opens it; %s goes back to the list where it was",
    async (how) => {
      const { router } = await openApp(plan(), "/", 60);
      await expect.element(entry()).toBeVisible();
      scroller().scrollTop = 600;
      await userEvent.click(entry());
      await expect.poll(() => addressOf(router)).toBe("/tasks");
      await expect.element(page.getByRole("heading", { name: "任務" })).toHaveFocus();
      expect(page.getByRole("banner").element().textContent).toContain("任務");
      if (how === "‹") await userEvent.click(page.getByRole("button", { name: "回到清單" }));
      else router.history.back();
      await expect.poll(() => addressOf(router)).toBe("/");
      await expect.element(entry()).toBeVisible();
      expect(scroller().scrollTop).toBe(600);
    },
  );

  test("新增 on the list makes a note", async () => {
    const { router } = await openApp([], "/");
    await expect.element(plus()).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "新增筆記", exact: true }));
    await expect.poll(() => addressOf(router)).toBe("/n/未命名.md");
  });
});

describe("adding a task", () => {
  test("新增 has a sheet with the box, the days and 新增, which saves it at once", async () => {
    const { vault } = await openApp([]);
    await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
    await openAdd("訂旅館");
    await userEvent.click(addSheet().getByRole("button", { name: "明天" }));
    await expect.element(addBox()).toHaveFocus();
    await userEvent.click(addButton());
    await expect.element(addSheet()).not.toBeInTheDocument();
    await expect.element(plus()).toHaveFocus();
    expect(rows()).toEqual([["之後", [["訂旅館", "明天"]]]]);
    await expect.poll(() => stored(vault)).toEqual([["訂旅館", "2026-12-24"]]);
    await openAdd();
    await expect.element(addBox()).toHaveValue("");
    await userEvent.keyboard("買票{Enter}");
    await expect.element(addSheet()).not.toBeInTheDocument();
    expect(taskTitles()).toEqual(["訂旅館", "買票"]);
  });

  test("a blank title adds nothing, and the sheet stays", async () => {
    await openApp([]);
    await openAdd("  {Enter}");
    await userEvent.click(addButton());
    await expect.element(addSheet()).toBeVisible();
    await expect.element(addBox()).toHaveFocus();
    expect(taskTitles()).toEqual([]);
  });

  test("選日期… has the date field in the sheet, and then says the day; a tap lets go of it", async () => {
    vi.spyOn(HTMLInputElement.prototype, "showPicker").mockReturnValue();
    await openApp([]);
    await openAdd("訂旅館");
    await userEvent.click(addSheet().getByRole("button", { name: "選日期…" }));
    await userEvent.fill(page.getByLabelText("日期", { exact: true }), "2026-12-30");
    const button = addSheet().getByRole("button", { name: "排到這天" });
    // With a mouse, the day picked in the calendar goes at once.
    if (button.query() !== null) await userEvent.click(button);
    const chosen = addSheet().getByRole("button", { name: "12/30 週三" });
    await expect.element(chosen).toHaveAttribute("aria-pressed", "true");
    await expect.element(addBox()).toHaveFocus();
    await userEvent.click(chosen);
    await expect.element(addSheet().getByRole("button", { name: "選日期…" })).toBeVisible();
    await userEvent.keyboard("{Enter}");
    await expect.poll(rows).toEqual([["沒排日期", [["訂旅館", ""]]]]);
  });

  test.each(WAYS_OUT)(
    "%s closes it and adds nothing; what was typed is there again",
    async (how) => {
      const { router } = await openApp(plan());
      await openAdd("訂旅館");
      await leave(how, router);
      expect(addressOf(router)).toBe("/tasks");
      expect(taskTitles()).toHaveLength(3);
      await openAdd();
      await expect.element(addBox()).toHaveValue("訂旅館");
    },
  );

  test.each([
    ["only what can be seen gets smaller", 508, 0],
    ["and is moved down, as iPhone does", 420, 60],
  ])("with the keyboard up (%s), all of it can be tapped", async (_, height, top) => {
    await openApp(plan());
    showSafeAreas({ top: 47, bottom: 34 });
    await openAdd("訂旅館");
    await showKeyboard(height, top);
    for (const target of [addBox(), ...addSheet().getByRole("button").all()]) {
      expect(canBeTapped(target.element())).toBe(true);
    }
    expect(boxOf(addSheet()).bottom).toBe(top + height);
  });

  test("新增 is not over the page while the keyboard is up", async () => {
    await openApp(plan());
    await openAdd("訂旅館");
    const shown = () =>
      document.querySelector(".phone-bar")?.checkVisibility({ visibilityProperty: true });
    expect(shown()).toBe(true);
    await showKeyboard(508);
    expect(shown()).toBe(false);
  });

  test("so it can in a small phone's window made smaller itself", async () => {
    await showOnPhone(320, 300);
    await openApp(plan());
    await openAdd("訂旅館");
    for (const target of [addBox(), ...addSheet().getByRole("button").all()]) {
      expect(canBeTapped(target.element())).toBe(true);
    }
  });

  test.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])("an input method's Enter (%s) adds nothing", async (_, composing) => {
    await openApp([]);
    await openAdd("訂旅館");
    addBox()
      .element()
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...composing }));
    await expect.element(addBox()).toHaveValue("訂旅館");
    expect(taskTitles()).toEqual([]);
  });

  test("a file Kushi must not change: the sheet says why, and keeps what is typed", async () => {
    const { vault, clock } = await openApp(NEWER);
    await expect.element(page.getByRole("alert")).toBeVisible();
    await userEvent.click(plus());
    await expect.poll(why).toMatch(/更新 Kushi/);
    await expect.element(addBox()).toHaveAttribute("readonly");
    await expect.element(addButton()).not.toBeInTheDocument();
    clock.advance(5000);
    expect(vault.textOf(TASKS)).toBe(NEWER);
  });
});

describe("a task", () => {
  test("its box finishes it; its row has no ⋯, and the day under the title", async () => {
    await openApp(plan());
    await expect
      .element(page.getByRole("button", { name: "這個任務的選單" }))
      .not.toBeInTheDocument();
    expect(rows()).toEqual([
      [
        "今天",
        [
          ["回覆確認信", "12/21 過期"],
          ["列打包清單", ""],
        ],
      ],
      ["之後", [["確認燈光", "12/28 週一"]]],
    ]);
    const [title, day] = [".task-title", ".task-date"].map(
      (part) => rowOf("回覆確認信").element().querySelector(part) ?? panic(`no ${part}`),
    );
    expect(day?.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title?.getBoundingClientRect().bottom ?? panic("no title"),
    );
    await userEvent.click(checkOf("列打包清單"));
    await expect.element(checkOf("列打包清單")).toBeChecked();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });

  test.each(["‹", "the system's back"])("%s leaves its page and keeps the title", async (how) => {
    const { router } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    if (how === "‹") await goBack();
    else router.history.back();
    await expect.poll(taskTitles).toContain("列打包清單和行程");
    expect(addressOf(router)).toBe("/tasks");
    await expect.element(taskOf("列打包清單和行程")).toHaveFocus();
  });

  test("Esc in the title leaves it as it was", async () => {
    const { vault, clock } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程{Escape}");
    await expect.element(heading()).toHaveTextContent("列打包清單");
    await expect.element(titleBox()).not.toBeInTheDocument();
    clock.advance(1000);
    expect(changesOf(vault, "列打包清單")).toEqual([]);
  });

  test("another day moves it there in the list, the title typed kept with it", async () => {
    const { vault, clock } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    await chooseDay("明天");
    await goBack();
    await expect
      .poll(() => rows()[1])
      .toEqual([
        "之後",
        [
          ["列打包清單和行程", "明天"],
          ["確認燈光", "12/28 週一"],
        ],
      ]);
    await expect.element(taskOf("列打包清單和行程")).toHaveFocus();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "列打包清單"))
      .toEqual([{ title: "列打包清單和行程" }, { day: "2026-12-24" }]);
    await openEdit("列打包清單和行程");
    await chooseDay("不排日期");
    await goBack();
    await expect.poll(() => rows()[2]).toEqual(["沒排日期", [["列打包清單和行程", ""]]]);
  });

  test("選日期… takes any other day", async () => {
    vi.spyOn(HTMLInputElement.prototype, "showPicker").mockReturnValue();
    await openApp([storedTask("寄草稿", { day: "2026-12-29" })]);
    await openEdit("寄草稿");
    // The day it is on is said there, and can still be changed.
    await chooseDay("12/29 週二");
    const field = page.getByLabelText("日期", { exact: true });
    await expect.element(field).toHaveFocus();
    field.element().dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true }));
    await userEvent.fill(field, "2026-12-30");
    await userEvent.click(daySheet().getByRole("button", { name: "排到這天" }));
    await expect.element(daySheet()).not.toBeInTheDocument();
    await goBack();
    await expect.poll(rows).toEqual([["之後", [["寄草稿", "12/30 週三"]]]]);
  });

  test("標成已取消 leaves it in its place; 已完成 has it later, with 改回未完成", async () => {
    const { router } = await openApp(plan());
    await openEdit("列打包清單");
    await chooseAction("標成已取消");
    await goBack();
    await expect.element(checkOf("列打包清單，已取消")).toBeChecked();
    expect(taskTitles()).toHaveLength(3);
    router.history.back();
    await router.navigate({ to: "/activity" });
    await router.navigate({ to: "/tasks" });
    await userEvent.click(page.getByRole("button", { name: "已完成" }));
    expect(finishedTasks()).toEqual([["列打包清單", "今天取消"]]);
    await openEdit("列打包清單");
    await chooseAction("改回未完成");
    await goBack();
    await expect.poll(finishedTasks).toEqual([]);
    expect(taskTitles()).toHaveLength(3);
  });

  test("已完成 is still open on coming back from one in there", async () => {
    await openApp([storedTask("寄草稿", { status: "done" })]);
    await userEvent.click(page.getByRole("button", { name: "已完成" }));
    await openEdit("寄草稿");
    await goBack();
    await expect.element(taskOf("寄草稿")).toHaveFocus();
  });

  test("刪除 has a notice with 復原 clear of the buttons, which puts it back", async () => {
    await openApp(plan());
    await openEdit("列打包清單");
    await chooseAction("刪除");
    await expect.poll(taskTitles).toEqual(["回覆確認信", "確認燈光"]);
    expect(textsOf(".notice-text")).toEqual(["已刪除「列打包清單」"]);
    expect(canBeTapped(undo().element())).toBe(true);
    expect(canBeTapped(plus().element())).toBe(true);
    const notice = document.querySelector(".notice") ?? panic("no notice");
    expect(notice.getBoundingClientRect().bottom).toBeLessThanOrEqual(boxOf(plus()).top);
    await userEvent.click(undo());
    expect(taskTitles()).toEqual(["回覆確認信", "列打包清單", "確認燈光"]);
  });

  test("a file that can no longer be changed: its page says why, what is typed still there", async () => {
    const { vault } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    vault.writeOutside(TASKS, NEWER);
    comeBack();
    await expect.poll(why).toMatch(/更新 Kushi/);
    await expect.element(titleBox()).toHaveValue("列打包清單和行程");
    await expect.element(titleBox()).toHaveAttribute("readonly");
    await expect
      .element(page.getByRole("button", { name: "這個任務的選單" }))
      .not.toBeInTheDocument();
    await goBack();
    await userEvent.click(taskOf("訂旅館"));
    await expect.element(heading()).toHaveTextContent("訂旅館");
    expect(why()).toMatch(/更新 Kushi/);
    expect(vault.textOf(TASKS)).toBe(NEWER);
  });

  test("a task added with Quick Add over its page leaves what is typed there", async () => {
    await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}k{/Shift}{/ControlOrMeta}");
    await expect.element(addSheet()).toBeVisible();
    await userEvent.keyboard("訂旅館{Enter}");
    await expect.element(addSheet()).not.toBeInTheDocument();
    await expect.element(titleBox()).toHaveValue("列打包清單和行程");
    await expect.element(titleBox()).toHaveFocus();
    await goBack();
    await expect.poll(taskTitles).toContain("訂旅館");
    expect(taskTitles()).toContain("列打包清單和行程");
  });

  describe("the app going to the background", () => {
    const show = (state: DocumentVisibilityState) => {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const titles = (vault: MemoryVault) =>
      changesOf(vault, "列打包清單")?.map(({ title }) => title);

    test("saves the title typed at once, the page staying as it is", async () => {
      const { vault, clock } = await openApp(plan());
      await openEdit("列打包清單");
      await typeTitle("和行");
      show("hidden");
      // The clock has not moved: it did not wait for the autosave.
      await expect.poll(() => titles(vault)).toEqual(["列打包清單和行"]);
      show("visible");
      await expect.element(titleBox()).toHaveValue("列打包清單和行");
      await expect.element(titleBox()).toHaveFocus();
      await userEvent.keyboard("程{Enter}");
      clock.advance(1000);
      await expect.poll(() => titles(vault)).toEqual(["列打包清單和行", "列打包清單和行程"]);
    });

    test.each([
      ["Esc", "{Escape}"],
      ["typing the old title again", "{Backspace}{Backspace}{Enter}"],
      ["leaving it blank", "{ControlOrMeta>}a{/ControlOrMeta}{Backspace}{Enter}"],
    ])("%s still leaves the title as it was before", async (_, keys) => {
      const { vault, clock } = await openApp(plan());
      await openEdit("列打包清單");
      await typeTitle("和行");
      show("hidden");
      await expect.poll(() => titles(vault)).toEqual(["列打包清單和行"]);
      show("visible");
      await userEvent.keyboard(keys);
      await expect.element(titleBox()).not.toBeInTheDocument();
      await expect.element(heading().getByRole("button", { name: "列打包清單" })).toBeVisible();
      clock.advance(1000);
      await expect.poll(() => titles(vault)).toEqual(["列打包清單和行", "列打包清單"]);
    });

    test("with nothing typed, records nothing", async () => {
      const { vault } = await openApp(plan());
      await openEdit("列打包清單");
      show("hidden");
      await frame();
      expect(titles(vault)).toEqual([]);
    });

    test.runIf(inChromium)(
      "saves no half composed word, but the word once it is composed",
      async () => {
        const { vault } = await openApp(plan());
        await openEdit("列打包清單");
        await typeTitle("和");
        await compose("ㄒㄧㄥˊ");
        await expect.element(titleBox()).toHaveValue("列打包清單和ㄒㄧㄥˊ");
        show("hidden");
        await expect.poll(() => titles(vault)).toEqual(["列打包清單和"]);
        await expect.element(titleBox()).toHaveValue("列打包清單和ㄒㄧㄥˊ");
        await cdp().send("Input.insertText", { text: "行" });
        await expect.element(titleBox()).toHaveValue("列打包清單和行");
        await expect.poll(() => titles(vault)).toEqual(["列打包清單和", "列打包清單和行"]);
      },
    );
  });

  test("deleted on another device meanwhile, its page says so, and ‹ leads to the list without it", async () => {
    const { vault } = await openApp(plan());
    await openEdit("列打包清單");
    const gone = storedFile(vault).tasks.map((task) =>
      task.title === "列打包清單"
        ? {
            ...task,
            changes: [
              ...task.changes,
              { id: "gone", at: "2026-12-23T00:00:00.000Z", set: { deleted: true } },
            ],
          }
        : task,
    );
    vault.writeOutside(TASKS, tasksFileText(gone));
    comeBack();
    await expect.element(heading()).toHaveTextContent("這個任務已經不在了");
    await goBack();
    await expect.poll(taskTitles).toEqual(["回覆確認信", "確認燈光"]);
    await expect.element(page.getByRole("heading", { name: "任務" })).toHaveFocus();
  });

  test.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229", { keyCode: 229 }],
  ])("an input method's Enter and Esc (%s) are its own", async (_, composing) => {
    await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    for (const key of ["Enter", "Escape"]) {
      titleBox()
        .element()
        .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...composing }));
    }
    await expect.element(titleBox()).toHaveValue("列打包清單和行程");
  });

  test("leaving its page for another keeps the title", async () => {
    const { router } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    await router.navigate({ to: "/activity" });
    await expect.element(titleBox()).not.toBeInTheDocument();
    await router.navigate({ to: "/tasks" });
    await expect.poll(taskTitles).toContain("列打包清單和行程");
  });
});

describe("the window crossing 720px", () => {
  const wideBox = () => page.getByRole("textbox", { name: "新增任務" });

  test("a new task half typed goes from the sheet to the box, and back, its day too", async () => {
    await openApp(plan());
    await openAdd("訂旅");
    await userEvent.click(addSheet().getByRole("button", { name: "明天" }));
    await showOnComputer();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(wideBox()).toHaveValue("訂旅");
    await expect.element(wideBox()).toHaveFocus();
    await expect.element(page.getByRole("button", { name: "日期：明天" })).toBeVisible();
    await userEvent.keyboard("館");
    await showOnPhone();
    await expect.element(addBox()).toHaveValue("訂旅館");
    await expect.element(addBox()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => rows()[1]?.[1]?.[0]).toEqual(["訂旅館", "明天"]);
  });

  test("a title half typed goes from its page to its place in the row, and back", async () => {
    const { vault, clock } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行");
    await showOnComputer();
    await expect.element(wideBox()).toBeVisible();
    await expect.element(titleBox()).toHaveValue("列打包清單和行");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("程");
    await showOnPhone();
    await expect.element(wideBox()).not.toBeInTheDocument();
    await expect.element(titleBox()).toHaveValue("列打包清單和行程");
    await expect.element(titleBox()).toHaveFocus();
    clock.advance(1000);
    expect(changesOf(vault, "列打包清單")).toEqual([]);
    await userEvent.keyboard("{Enter}");
    await expect.element(heading()).toHaveTextContent("列打包清單和行程");
  });

  test("deleted on another device while its title is typed, what is typed is kept with it", async () => {
    const { vault, clock } = await openApp(plan());
    await openEdit("列打包清單");
    await typeTitle("和行程");
    vault.writeOutside(
      TASKS,
      tasksFileText(
        storedFile(vault).tasks.map((task) => ({
          ...task,
          changes: [
            ...task.changes,
            { id: `gone-${task.id}`, at: "2026-12-23T00:00:00.000Z", set: { deleted: true } },
          ],
        })),
      ),
    );
    const reads = vi.spyOn(vault, "readNote");
    comeBack();
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await showOnComputer();
    await expect.element(wideBox()).toBeVisible();
    clock.advance(1000);
    await expect
      .poll(() => changesOf(vault, "列打包清單")?.at(-1))
      .toEqual({
        title: "列打包清單和行程",
      });
  });

  test("the sheet with nothing typed only closes", async () => {
    await openApp(plan());
    await openAdd();
    await showOnComputer();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(wideBox()).toBeVisible();
    await showOnPhone();
    await expect.element(plus()).toBeVisible();
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the size of things", () => {
  const LONG = "https://kushi.test/一個沒有空格的很長很長很長的網址".repeat(3);

  test.each([390, 320])("nothing scrolls sideways at %ipx", async (width) => {
    await showOnPhone(width, 640);
    await openApp([storedTask(LONG, { day: "2026-12-21" }), ...plan()]);
    noSidewaysScroll();
    await openAdd(LONG);
    noSidewaysScroll();
    expect(boxOf(addSheet())).toMatchObject({ left: 0, width });
    await userEvent.keyboard("{Enter}");
    await openEdit("確認燈光");
    noSidewaysScroll();
  });

  test("the last task can be scrolled clear of the buttons", async () => {
    await openApp(Array.from({ length: 30 }, (_, index) => storedTask(`任務${index + 1}號`)));
    window.scrollTo(0, document.documentElement.scrollHeight);
    const last = Array.from(document.querySelectorAll(".task-row")).at(-1) ?? panic("no row");
    await expect
      .poll(() => last.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(boxOf(plus()).top);
  });

  // A touch screen over CDP: only Chromium.
  test.runIf(inChromium)("what a finger taps is at least 44px, what is typed 16px", async () => {
    await emulateTouchScreen();
    vi.spyOn(HTMLInputElement.prototype, "showPicker").mockReturnValue();
    await openApp([...plan(), storedTask("寄草稿", { status: "done" })]);
    const big = (element: Element) => {
      const { width, height } = element.getBoundingClientRect();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    };
    const all = (selector: string) => {
      const found = Array.from(document.querySelectorAll(selector)).filter((one) => {
        // What an editor shows only at times.
        if (one.closest(".kushi-editor") === null) return true;
        return one.checkVisibility();
      });
      expect(found.length).toBeGreaterThan(0);
      return found;
    };
    all(".task-page button").forEach(big);
    all(".top-bar button").forEach(big);
    await openAdd("訂旅館");
    all("dialog[open] button").forEach(big);
    const size = (element: Element) => Number.parseFloat(getComputedStyle(element).fontSize);
    expect(size(addBox().element())).toBeGreaterThanOrEqual(16);
    await userEvent.keyboard("{Enter}");
    await openEdit("訂旅館");
    all(".top-bar button").forEach(big);
    big(heading().getByRole("button").element());
    await userEvent.click(page.getByRole("button", { name: /的日期$/ }));
    all("dialog[open] button").forEach(big);
    await userEvent.click(daySheet().getByRole("button", { name: "選日期…" }));
    const field = page.getByLabelText("日期", { exact: true });
    big(field.element());
    expect(size(field.element())).toBeGreaterThanOrEqual(16);
    big(daySheet().getByRole("button", { name: "排到這天" }).element());
    // An iPhone's wheels change the day at every turn: it waits for the button.
    await userEvent.fill(field, "2026-12-30");
    await expect.element(daySheet()).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await chooseAction("刪除");
    big(undo().element());
  });

  test.runIf(inChromium)("a finger drags the sheet away", async () => {
    await emulateTouchScreen();
    await openApp(plan());
    await openAdd("訂旅館");
    const { top } = boxOf(addSheet());
    await touchDrag({ x: 195, y: top + 10 }, { x: 195, y: top + 220 });
    await expect.element(addSheet()).not.toBeInTheDocument();
  });

  test.runIf(inChromium)("Enter while composing is the input method's", async () => {
    await openApp([]);
    await openAdd("訂");
    await compose("ㄌㄩˇ");
    await cdp().send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "Process",
      code: "Enter",
      windowsVirtualKeyCode: 229,
      nativeVirtualKeyCode: 229,
    });
    await expect.element(addBox()).toHaveValue("訂ㄌㄩˇ");
    await cdp().send("Input.insertText", { text: "旅" });
    await userEvent.keyboard("{Enter}");
    await expect.poll(taskTitles).toEqual(["訂旅"]);
  });
});
