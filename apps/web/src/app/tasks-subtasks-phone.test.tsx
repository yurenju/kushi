// Subtasks (子任務) in the phone layout: in the task's Bottom Sheet 編輯任務, which goes on into each of them and back.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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
  unmountApps,
} from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const FOLDER = "專案/書櫃";
const README = `${FOLDER}/README.md`;

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  localStorage.clear();
});

const openTasks = async (tasks: readonly StoredTask[] | string, path = "/tasks") => {
  // Where another test left it, it could be over a row.
  await mouse.move(0, 0);
  const vault = vaultOf({
    [TASKS]: typeof tasks === "string" ? tasks : tasksFileText(tasks),
    [README]: "書櫃\n",
  });
  const app = await openAppOn(vault, path);
  if (path !== "/") await expect.poll(taskTitles).not.toEqual([]);
  return app;
};
type App = Awaited<ReturnType<typeof openTasks>>;

const made = (minute: number) => new Date(Date.UTC(2026, 11, 20, 1, minute)).toISOString();
/** 陽台種菜 with 把東西買齊, which has three of its own, one done; 決定種什麼, done; and 整理書櫃, linked to a folder. */
const balcony = () => {
  const top = storedTask("陽台種菜", { description: "自己種的菜" }, made(0));
  const buy = storedTask("把東西買齊", { parent: top.id }, made(1));
  return [
    top,
    buy,
    storedTask("量長寬", { parent: buy.id, day: "2026-12-23" }, made(2)),
    storedTask("訂花盆", { parent: buy.id }, made(3)),
    storedTask("問鄰居", { parent: buy.id, status: "done" }, made(4)),
    storedTask("決定種什麼", { parent: top.id, status: "done" }, made(5)),
    storedTask("整理書櫃", { parent: top.id, folder: FOLDER }, made(6)),
  ];
};

const sheet = () => page.getByRole("dialog", { name: "編輯任務" });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const inSheet = (title: string) => sheet().getByRole("button", { name: new RegExp(`^${title}`) });
const boxInSheet = (title: string) => sheet().getByRole("checkbox", { name: title });
const adding = () => sheet().getByRole("textbox", { name: "新增子任務" });
const up = (title: string) => sheet().getByRole("button", { name: `退回「${title}」` });
const rowsInSheet = () => textsOf("dialog[open] .subtasks .task-title");
const openTop = async (title = "陽台種菜") => {
  await userEvent.click(page.getByRole("button", { name: new RegExp(`^${title}`) }).last());
  await expect.element(sheet()).toBeVisible();
  await expect.element(titleBox()).toHaveValue(title);
};
const goInto = async (title: string) => {
  await userEvent.click(inSheet(title));
  await expect.element(titleBox()).toHaveValue(title);
};
const save = ({ clock }: App) => clock.advance(1000);
const named = ({ vault }: App, title: string) =>
  storedFile(vault).tasks.find((task) => task.title === title);
const back = ({ router }: App) => {
  router.history.back();
};

describe("in a task's sheet", () => {
  test("all levels of them are listed, with their days, the finished ones put away", async () => {
    await openTasks(balcony());
    await openTop();
    expect(rowsInSheet()).toEqual(["把東西買齊", "量長寬", "訂花盆", "整理書櫃"]);
    expect(inSheet("量長寬").element().textContent).toContain("今天");
    const putAway = sheet().getByRole("button", { name: "已完成 2" });
    await expect.element(putAway).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(putAway);
    expect(rowsInSheet().slice(4)).toEqual(["問鄰居", "決定種什麼"]);
    // Folded on this device, as on a computer.
    await userEvent.click(sheet().getByRole("button", { name: "「把東西買齊」的子任務" }));
    expect(rowsInSheet().slice(0, 2)).toEqual(["把東西買齊", "整理書櫃"]);
  });

  test("they are added one after another and checked, the sheet staying", async () => {
    const app = await openTasks([storedTask("送走舊家具")]);
    await openTop("送走舊家具");
    await userEvent.click(adding());
    await userEvent.keyboard("拍照{Enter}約回收{Enter}");
    await expect.element(adding()).toHaveFocus();
    expect(rowsInSheet()).toEqual(["拍照", "約回收"]);
    await userEvent.click(boxInSheet("拍照"));
    await expect.element(boxInSheet("拍照")).toBeChecked();
    await expect.element(sheet()).toBeVisible();
    save(app);
    await expect.poll(() => named(app, "拍照")?.status).toBe("done");
    expect(named(app, "約回收")?.parent).toBe(named(app, "送走舊家具")?.id);
  });

  test("checked with others below it, it is asked about over the sheet", async () => {
    await openTasks(balcony());
    await openTop();
    await userEvent.click(boxInSheet("把東西買齊"));
    const question = page.getByRole("dialog", { name: "完成「把東西買齊」？" });
    await userEvent.click(question.getByRole("menuitem", { name: "一起完成" }));
    await expect.element(question).not.toBeInTheDocument();
    await expect.element(boxInSheet("訂花盆")).toBeChecked();
    await expect.element(sheet()).toBeVisible();
  });
});

describe("a tap on one", () => {
  test("shows it in the sheet; ‹ goes back to the one above, what was typed in both kept", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await userEvent.click(titleBox());
    await userEvent.keyboard("{End}囉");
    await goInto("把東西買齊");
    // No keyboard yet, as when a sheet opens.
    await expect.element(titleBox()).not.toHaveFocus();
    expect(rowsInSheet()).toEqual(["量長寬", "訂花盆"]);
    await userEvent.click(titleBox());
    await userEvent.keyboard("{End}了");
    await goInto("訂花盆");
    await userEvent.click(up("把東西買齊了"));
    await expect.element(inSheet("訂花盆")).toHaveFocus();
    await userEvent.click(up("陽台種菜囉"));
    await expect.element(titleBox()).toHaveValue("陽台種菜囉");
    await expect.element(inSheet("把東西買齊了")).toHaveFocus();
    expect(document.querySelectorAll("dialog[open]")).toHaveLength(1);
    save(app);
    await expect
      .poll(() => changesOf(app.vault, "把東西買齊"))
      .toEqual([{ title: "把東西買齊了" }]);
  });

  test("another device having changed it, or the one above, it is shown as it is now", async () => {
    const { vault } = await openTasks(balcony());
    const change = (title: string, set: object, id: string) => {
      vault.writeOutside(
        TASKS,
        tasksFileText(
          storedFile(vault).tasks.map((task) =>
            task.title === title
              ? {
                  ...task,
                  changes: [
                    ...task.changes,
                    { id, at: "2026-12-23T00:30:00.000Z", set: { ...set } },
                  ],
                }
              : task,
          ),
        ),
      );
    };
    const seen = async () => {
      const reads = vi.spyOn(vault, "readNote");
      comeBack();
      await expect
        .poll(() => reads.mock.settledResults.map(({ type }) => type))
        .toContain("fulfilled");
      reads.mockRestore();
      await frame();
    };
    await openTop();
    change("把東西買齊", { title: "把東西都買齊", description: "先列清單" }, "there-1");
    await seen();
    await userEvent.click(inSheet("把東西買齊"));
    await expect.element(titleBox()).toHaveValue("把東西都買齊");
    await expect.element(sheet().getByText("先列清單")).toBeVisible();
    change("陽台種菜", { title: "陽台的菜園" }, "there-2");
    await seen();
    await userEvent.click(sheet().getByRole("button", { name: /^退回/ }));
    await expect.element(titleBox()).toHaveValue("陽台的菜園");
  });

  test("the system's back goes up one at a time, then closes the sheet, then leaves the page", async () => {
    const app = await openTasks(balcony(), "/");
    await userEvent.click(page.getByRole("banner").getByRole("link", { name: "任務" }));
    await openTop();
    await goInto("把東西買齊");
    await goInto("量長寬");
    back(app);
    await expect.element(titleBox()).toHaveValue("把東西買齊");
    back(app);
    await expect.element(titleBox()).toHaveValue("陽台種菜");
    back(app);
    await expect.element(sheet()).not.toBeInTheDocument();
    expect(addressOf(app.router)).toBe("/tasks");
    await expect.element(page.getByRole("button", { name: /^陽台種菜/ }).last()).toHaveFocus();
    back(app);
    await expect.poll(() => addressOf(app.router)).toBe("/");
  });

  test.each([
    ["Esc", "{Escape}"],
    ["Enter in the title", "{Enter}"],
  ])("%s goes up one", async (_, key) => {
    await openTasks(balcony());
    await openTop();
    await goInto("把東西買齊");
    if (key === "{Enter}") await userEvent.click(titleBox());
    await userEvent.keyboard(key);
    await expect.element(titleBox()).toHaveValue("陽台種菜");
    await userEvent.keyboard("{Escape}");
    await expect.element(sheet()).not.toBeInTheDocument();
  });

  test("a tap outside closes the sheet from any level, what was typed kept, nothing left on the history", async () => {
    const app = await openTasks(balcony(), "/");
    await userEvent.click(page.getByRole("banner").getByRole("link", { name: "任務" }));
    await openTop();
    await goInto("把東西買齊");
    await userEvent.click(titleBox());
    await userEvent.keyboard("{End}了");
    await mouse.click(200, 8);
    await expect.element(sheet()).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: /^陽台種菜/ }).last()).toHaveFocus();
    save(app);
    await expect.poll(() => named(app, "把東西買齊了")).toBeDefined();
    back(app);
    await expect.poll(() => addressOf(app.router)).toBe("/");
  });

  test("a day chosen for it goes back to the one above, which says it", async () => {
    await openTasks(balcony());
    await openTop("陽台種菜");
    await goInto("訂花盆");
    await userEvent.click(sheet().getByRole("button", { name: "明天" }));
    await expect.element(titleBox()).toHaveValue("把東西買齊");
    expect(inSheet("訂花盆").element().textContent).toContain("明天");
    await expect.element(inSheet("訂花盆")).toHaveFocus();
  });

  test("deleted, the sheet is gone too, so that 復原 can be tapped", async () => {
    await openTasks(balcony());
    await openTop();
    await goInto("把東西買齊");
    await userEvent.click(sheet().getByRole("menuitem", { name: "刪除" }));
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await expect.element(page.getByText("已刪除「把東西買齊」和底下 3 個任務")).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await openTop();
    expect(rowsInSheet()).toContain("把東西買齊");
  });

  test("one linked to a folder opens its main note; back is on the page it was on", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await userEvent.click(inSheet("整理書櫃"));
    await expect.poll(() => addressOf(app.router)).toBe(`/n/${README}`);
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    back(app);
    await expect.poll(() => addressOf(app.router)).toBe("/tasks");
  });

  test("one below another opened on the main note's page goes back there at once", async () => {
    const top = storedTask("整理書櫃", { folder: FOLDER }, made(0));
    const sort = storedTask("分類", { parent: top.id }, made(1));
    const app = await openTasks(
      [top, sort, storedTask("小說", { parent: sort.id }, made(2))],
      `/n/${README}`,
    );
    await userEvent.click(page.getByRole("button", { name: /^小說/ }));
    await expect.element(titleBox()).toHaveValue("小說");
    await expect.element(up("分類")).not.toBeInTheDocument();
    back(app);
    await expect.element(sheet()).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: /^分類/ }));
    await goInto("小說");
    back(app);
    await expect.element(titleBox()).toHaveValue("分類");
    back(app);
    await expect.element(sheet()).not.toBeInTheDocument();
    await expect.element(page.getByRole("button", { name: /^分類/ })).toHaveFocus();
    expect(addressOf(app.router)).toBe(`/n/${README}`);
  });

  test("while tasks cannot be changed they can all be looked at", async () => {
    await openTasks(JSON.stringify({ version: 2, tasks: balcony() }));
    await openTop();
    await expect.element(adding()).not.toBeInTheDocument();
    await goInto("把東西買齊");
    await userEvent.click(up("陽台種菜"));
    await expect.element(titleBox()).toHaveValue("陽台種菜");
  });
});

describe("the window crossing 720px", () => {
  const box = () => page.getByRole("textbox", { name: "新增子任務" });

  test("a new subtask half typed goes on in the row, and back in the sheet", async () => {
    await openTasks(balcony());
    await openTop();
    await userEvent.click(adding());
    await userEvent.keyboard("搭棚");
    await showOnComputer();
    await expect.element(sheet()).not.toBeInTheDocument();
    await expect.element(box()).toHaveValue("搭棚");
    await expect.element(box()).toHaveFocus();
    await userEvent.keyboard("架");
    await showOnPhone();
    await expect.element(sheet()).toBeVisible();
    await expect.element(adding()).toHaveValue("搭棚架");
    await expect.element(adding()).toHaveFocus();
    await userEvent.keyboard("子{Enter}");
    expect(rowsInSheet()).toContain("搭棚架子");
  });

  test("a subtask further in goes on in its own row, and ‹ is there again after", async () => {
    await openTasks(balcony());
    await openTop();
    await goInto("把東西買齊");
    await userEvent.click(titleBox());
    await userEvent.keyboard("{End}了");
    await showOnComputer();
    await expect.element(titleBox()).toHaveValue("把東西買齊了");
    await expect.element(titleBox()).toHaveFocus();
    await showOnPhone();
    await expect.element(titleBox()).toHaveValue("把東西買齊了");
    await userEvent.click(up("陽台種菜"));
    await expect.element(titleBox()).toHaveValue("陽台種菜");
  });
});

describe("the size of things", () => {
  const LONG = "https://kushi.test/一個沒有空格的很長很長很長的網址".repeat(3);

  test.each([
    ["only what can be seen gets smaller", () => showKeyboard(420, 60)],
    ["the window itself does", () => showOnPhone(390, 420)],
  ])("with the keyboard up (%s), what is added is above it", async (_, showIt) => {
    showSafeAreas({ top: 47, bottom: 34 });
    await openTasks([...balcony()]);
    await openTop();
    await userEvent.click(adding());
    await showIt();
    await expect.poll(() => canBeTapped(adding().element())).toBe(true);
    for (const title of ["甲", "乙", "丙"]) {
      await userEvent.keyboard(`${title}{Enter}`);
      expect(canBeTapped(adding().element())).toBe(true);
    }
  });

  test("nothing is wider than 320px, five levels down", async () => {
    await showOnPhone(320, 640);
    const levels: StoredTask[] = [];
    for (let level = 0; level < 5; level += 1) {
      const parent = levels.at(-1);
      levels.push(
        storedTask(
          `${level}${LONG}`,
          parent === undefined ? {} : { parent: parent.id },
          made(level),
        ),
      );
    }
    await openTasks(levels);
    await userEvent.click(page.getByRole("button", { name: /^0/ }).last());
    await expect.element(sheet()).toBeVisible();
    const body = () => document.querySelector(".bottom-sheet-body") ?? panic("no sheet");
    expect(body().scrollWidth).toBe(body().clientWidth);
    await userEvent.click(inSheet("1"));
    await expect.element(titleBox()).toHaveValue(`1${LONG}`);
    expect(body().scrollWidth).toBe(body().clientWidth);
    expect(document.documentElement.scrollWidth).toBe(innerWidth);
    const last = Array.from(document.querySelectorAll("dialog[open] .task-title")).at(-1);
    expect(last?.getBoundingClientRect().width).toBeGreaterThan(100);
  });

  const shelf = () => {
    const top = storedTask("整理書櫃", { folder: FOLDER, day: "2026-12-23" }, made(0));
    const rest = Array.from({ length: 6 }, (_, index) =>
      storedTask(`第${index + 1}層`, { parent: top.id }, made(index + 1)),
    );
    return [top, ...rest];
  };

  test("on the main note's page too, what is added stays above the keyboard", async () => {
    await openTasks(shelf(), `/n/${README}`);
    const box = page.getByRole("textbox", { name: "新增子任務" });
    await userEvent.click(box);
    await showKeyboard(420);
    for (const title of ["甲", "乙", "丙"]) {
      await userEvent.keyboard(`${title}{Enter}`);
      expect(canBeTapped(box.element())).toBe(true);
    }
  });

  test.runIf(inChromium)("the task over its main note is as large for a finger", async () => {
    await emulateTouchScreen();
    await openTasks(shelf(), `/n/${README}`);
    const reach = (element: Element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      const x = (left + right) / 2;
      const hits = Array.from({ length: 120 }, (_, index) => (top + bottom) / 2 - 60 + index);
      return hits.filter((y) => element.contains(document.elementFromPoint(x, y))).length;
    };
    const main = page.getByRole("main");
    const parts = [
      main.getByRole("checkbox", { name: "整理書櫃" }),
      main.getByRole("button", { name: "整理書櫃", exact: true }),
      main.getByRole("button", { name: "今天，「整理書櫃」的日期" }),
      main.getByRole("button", { name: "這個任務的選單" }),
    ];
    // The title gives the date a little of its own.
    expect(parts.map((part) => reach(part.element()) >= 40)).toEqual([true, true, true, true]);
    expect(reach(parts[2]?.element() ?? panic("no date"))).toBeGreaterThanOrEqual(44);
  });

  // A touch screen over CDP: only Chromium.
  test.runIf(inChromium)("what a finger taps is at least 44px, what is typed 16px", async () => {
    await emulateTouchScreen();
    await openTasks(balcony());
    await openTop();
    await goInto("把東西買齊");
    const { height, width } =
      adding().element().closest("label")?.getBoundingClientRect() ?? panic("no row");
    expect(Math.min(height, width)).toBeGreaterThanOrEqual(44);
    expect(Number.parseFloat(getComputedStyle(adding().element()).fontSize)).toBe(16);
    const buttons = Array.from(document.querySelectorAll("dialog[open] button")).filter((one) =>
      one.checkVisibility(),
    );
    expect(buttons.length).toBeGreaterThan(8);
    const small = buttons.filter((button) => {
      const { width: wide, height: high } = button.getBoundingClientRect();
      // The arrow that folds takes a finger from the sheet's edge on.
      return high < 44 || (wide < 44 && !button.classList.contains("task-fold"));
    });
    expect(small.map(({ outerHTML }) => outerHTML)).toEqual([]);
  });
});
