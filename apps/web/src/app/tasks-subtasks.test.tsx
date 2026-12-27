// Subtasks (子任務): under the task they belong to, and listed by their days, saying where they belong.
import { afterEach, describe, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { comeBack, showOnComputer, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  finishedTasks,
  openAppOn,
  storedFile,
  storedTask,
  type StoredTask,
  taskGroups,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";
import { frame } from "./typing-testing.ts";

const TASKS = ".kushi/tasks.json";
const SETTINGS = ".kushi/settings.json";
const TODAY = "日記/2026-12-23.md";

afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const openTasks = async (tasks: readonly StoredTask[], path = "/tasks") => {
  // Where another test left it, it could be over a row.
  await mouse.move(0, 0);
  const vault = vaultOf({
    [TASKS]: tasksFileText(tasks),
    [TODAY]: "喝咖啡。\n",
    [SETTINGS]: JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      dailyNotes: { folder: "日記" },
    }),
  });
  const app = await openAppOn(vault, path);
  await expect.poll(taskTitles).not.toEqual([]);
  return app;
};

/** 陽台種菜 with four subtasks, 決定種什麼 done long ago, and three under 把東西買齊. */
const balcony = () => {
  const made = (minute: number) => new Date(Date.UTC(2026, 11, 20, 1, minute)).toISOString();
  const top = storedTask("陽台種菜", { description: "自己種的菜煮一餐" }, made(0));
  const buy = storedTask("把東西買齊", { parent: top.id }, made(2));
  return [
    top,
    storedTask("決定種什麼", { parent: top.id, status: "done" }, made(1)),
    buy,
    storedTask("量長寬", { parent: buy.id, day: "2026-12-23" }, made(3)),
    storedTask("比較培養土", { parent: buy.id, day: "2026-12-24" }, made(4)),
    storedTask("訂花盆", { parent: buy.id }, made(5)),
    storedTask("種下第一批", { parent: top.id }, made(6)),
    storedTask("第一次收成", { parent: top.id }, made(7)),
    storedTask("繳電話費", {}, made(8)),
  ];
};

const titleOf = (title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title}，(有說明，)?(修改標題|看說明)$`) });
const under = (title: string) => page.getByRole("list", { name: `「${title}」的子任務` });
const fold = (title: string) => page.getByRole("button", { name: `「${title}」的子任務` });
const titleBox = () => page.getByRole("textbox", { name: "任務的標題" });
const adding = () => page.getByRole("textbox", { name: "新增子任務" });
const boxIn = (list: ReturnType<typeof under>, title: string) =>
  list.getByRole("checkbox", { name: title });
/** The rows under the open task as they show, all levels of them: titles, and what is before the day. */
const subtaskRows = () =>
  Array.from(document.querySelectorAll(".subtasks .task-row"), (row) =>
    [row.querySelector(":scope > .task-title"), row.querySelector(":scope > .task-progress")]
      .map((part) => part?.textContent ?? "")
      .join(" ")
      .trim(),
  );
const taskOf = (vault: MemoryVault, title: string) =>
  storedFile(vault).tasks.find((task) => task.title === title) ?? panic(`no ${title}`);
const saved = async ({ vault, clock }: Awaited<ReturnType<typeof openTasks>>, title: string) => {
  clock.advance(1000);
  await expect.poll(() => storedFile(vault).tasks.map((task) => task.title)).toContain(title);
  return taskOf(vault, title);
};

/** Opens 陽台種菜 in 沒排日期. */
const openTop = async () => {
  await userEvent.click(titleOf("陽台種菜"));
  await expect.element(titleBox()).toHaveFocus();
};

describe("under the task they belong to", () => {
  test("open, it has them under the description, all levels, and a row that adds one", async () => {
    await openTasks(balcony());
    await expect.element(page.getByRole("img", { name: "4 個子任務，完成 1 個" })).toBeVisible();
    await openTop();
    expect(subtaskRows()).toEqual([
      "把東西買齊 0／3",
      "量長寬",
      "比較培養土",
      "訂花盆",
      "種下第一批",
      "第一次收成",
    ]);
    await expect.element(adding()).toBeVisible();
    // Open, it does not say how many: they are there.
    expect(document.querySelectorAll(".task-row[data-expanded] > .task-progress")).toHaveLength(0);
    // They say their days, today's too.
    expect(under("把東西買齊").element().textContent).toContain("今天");
  });

  test("Enter adds one after another, under it alone; the description typed goes on", async () => {
    const app = await openTasks([storedTask("把舊家具送走")]);
    await userEvent.click(titleOf("把舊家具送走"));
    await userEvent.click(adding());
    await userEvent.keyboard("拍照{Enter}約回收{Enter}  {Enter}");
    await expect.element(adding()).toHaveFocus();
    expect(subtaskRows()).toEqual(["拍照", "約回收"]);
    const made = await saved(app, "約回收");
    expect(made).toMatchObject({ parent: taskOf(app.vault, "把舊家具送走").id, day: null });
    expect(storedFile(app.vault).version).toBe(1);
    await expect.element(titleBox()).toBeVisible();
    // Not among those on no day.
    expect(taskGroups().map(([name, count]) => [name, count])).toEqual([["沒排日期", "1"]]);
    await userEvent.keyboard("{Escape}");
    await expect.element(titleOf("把舊家具送走")).toHaveFocus();
    await expect.element(page.getByRole("img", { name: "2 個子任務，完成 0 個" })).toBeVisible();
  });

  test("one finished there stays in its place, the task still open, until the page is left", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await userEvent.keyboard("和香草");
    await userEvent.click(boxIn(under("陽台種菜"), "種下第一批"));
    await expect.element(boxIn(under("陽台種菜"), "種下第一批")).toBeChecked();
    // What is typed in the task above goes on.
    await expect.element(titleBox()).toHaveValue("陽台種菜和香草");
    expect(subtaskRows()).toContain("種下第一批");
    await expect.element(page.getByRole("button", { name: "已完成 1" })).toBeVisible();

    await app.router.navigate({ to: "/" });
    await app.router.navigate({ to: "/tasks" });
    await userEvent.click(titleOf("陽台種菜和香草"));
    expect(subtaskRows()).not.toContain("種下第一批");
    await userEvent.click(page.getByRole("button", { name: "已完成 2" }));
    const finished = page.getByRole("list", { name: "「陽台種菜和香草」已完成的子任務" });
    await expect.element(boxIn(finished, "決定種什麼")).toBeVisible();
    // Opened again, it is back among the others, with the focus.
    await userEvent.click(boxIn(finished, "種下第一批"));
    await expect.element(boxIn(under("陽台種菜和香草"), "種下第一批")).toHaveFocus();
  });

  test("another day, and 刪除 with 復原, are as anywhere, the task staying open", async () => {
    const app = await openTasks(balcony());
    await openTop();
    const date = under("陽台種菜").getByRole("button", { name: "排日期，「第一次收成」的日期" });
    await userEvent.click(date);
    await userEvent.click(page.getByRole("menuitem", { name: /^明天/ }));
    await expect
      .element(under("陽台種菜").getByRole("button", { name: "明天，「第一次收成」的日期" }))
      .toHaveFocus();
    await expect.element(titleBox()).toBeVisible();
    // It is in that day's group now, too.
    expect(taskGroups()[1]?.[2]).toContainEqual(["第一次收成", "明天"]);

    const row = under("把東西買齊").getByRole("listitem").filter({ hasText: "訂花盆" });
    await userEvent.hover(row);
    await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }));
    await userEvent.click(page.getByRole("menuitem", { name: "刪除" }));
    expect(subtaskRows()).not.toContain("訂花盆");
    await expect.element(adding()).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "復原" }));
    expect((await saved(app, "訂花盆")).changes.at(-1)?.set).toEqual({ deleted: false });
  });

  test("its title opens it in its place, those above it staying open", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await userEvent.click(titleOf("把東西買齊"));
    await expect.element(titleBox()).toHaveValue("把東西買齊");
    await expect.element(titleOf("陽台種菜")).toBeVisible();
    // Its description still shows, to be read.
    expect(document.querySelector(".task-page")?.textContent).toContain("自己種的菜煮一餐");
    expect(subtaskRows()).toContain("種下第一批");
    // Two rows add one: its own, right under its subtasks, and the one of the task above.
    await userEvent.click(adding().first());
    await userEvent.keyboard("找推車{Enter}");
    expect(subtaskRows()).toContain("找推車");
    expect((await saved(app, "找推車")).parent).toBe(taskOf(app.vault, "把東西買齊").id);

    await userEvent.click(titleBox());
    await userEvent.keyboard("{End}囉{Enter}");
    await expect.element(titleOf("把東西買齊囉")).toHaveFocus();
    await expect.element(adding()).toBeVisible();
    // Pressing the description of the one above goes on with that.
    await userEvent.click(page.getByRole("textbox", { name: "說明" }));
    await expect.element(titleBox()).toHaveValue("陽台種菜");
    await expect.element(page.getByRole("textbox", { name: "說明" })).toHaveFocus();
    // A press anywhere else closes all of it.
    await userEvent.click(page.getByRole("heading", { name: "任務" }));
    await expect.element(adding()).not.toBeInTheDocument();
  });

  test("one with its own under it folds, and is so the next time", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await expect.element(fold("把東西買齊")).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(fold("把東西買齊"));
    expect(subtaskRows()).toEqual(["把東西買齊 0／3", "種下第一批", "第一次收成"]);
    await app.router.navigate({ to: "/" });
    await app.router.navigate({ to: "/tasks" });
    await openTop();
    expect(subtaskRows()).toEqual(["把東西買齊 0／3", "種下第一批", "第一次收成"]);
    await userEvent.click(fold("把東西買齊"));
    expect(subtaskRows()).toContain("訂花盆");
  });

  test("in a finished task opened in 已完成, each says its own day, to be changed", async () => {
    const top = storedTask("搬家", { status: "done" });
    await openTasks([top, storedTask("退租", { parent: top.id, day: "2026-12-24" })]);
    await userEvent.click(page.getByRole("button", { name: "已完成", exact: true }));
    await userEvent.click(titleOf("搬家"));
    await expect
      .element(under("搬家").getByRole("button", { name: "明天，「退租」的日期" }))
      .toBeVisible();
  });

  test("one under a folded one, opened there, is edited in its place", async () => {
    await openTasks(balcony());
    await openTop();
    await userEvent.click(fold("把東西買齊"));
    await userEvent.click(titleOf("把東西買齊"));
    await userEvent.click(titleOf("訂花盆"));
    await expect.element(titleBox()).toHaveValue("訂花盆");
    await expect.element(titleBox()).toHaveFocus();
    await expect.element(fold("把東西買齊")).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Enter}");
    await expect.element(titleOf("訂花盆")).toHaveFocus();
  });

  describe("the finished ones", () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 1, minute)).toISOString();
    /** 陽台種菜, with finished ones on every level: 訂花盆 under an open one, 量長寬 under a finished one. */
    const withFinished = () => {
      const top = storedTask("陽台種菜", {}, at(0));
      const buy = storedTask("把東西買齊", { parent: top.id }, at(1));
      const plan = storedTask("決定種什麼", { parent: top.id, status: "done" }, at(2));
      return [
        top,
        buy,
        plan,
        storedTask("訂花盆", { parent: buy.id, status: "done" }, at(3)),
        storedTask("量長寬", { parent: plan.id, status: "cancelled" }, at(4)),
        storedTask("問鄰居", { parent: plan.id }, at(5)),
      ];
    };
    const putAway = () => page.getByRole("button", { name: /^已完成 \d/ });
    const finished = () => page.getByRole("list", { name: "「陽台種菜」已完成的子任務" });

    test("of every level are in one 已完成 at the end, each saying where it belongs", async () => {
      await openTasks(withFinished());
      await openTop();
      expect(subtaskRows()).toEqual(["把東西買齊 1／1"]);
      // Nothing to show or hide under it.
      await expect.element(fold("把東西買齊")).not.toBeInTheDocument();
      expect(textsOf(".finished-subtasks-toggle")).toEqual(["已完成 2"]);
      expect(document.querySelector(".subtasks")?.lastElementChild?.textContent).toBe("已完成 2");
      await userEvent.click(putAway());
      expect(subtaskRows().slice(1)).toEqual(["訂花盆", "決定種什麼 0／1", "量長寬", "問鄰居"]);
      expect(textsOf(".subtasks .task-parents")).toEqual(["陽台種菜 › 把東西買齊"]);
      expect(textsOf(".subtasks .task-finished-day")).toHaveLength(3);
      // Opening one in between makes no other.
      await userEvent.click(titleOf("把東西買齊"));
      expect(textsOf(".finished-subtasks-toggle")).toEqual(["已完成 2"]);
    });

    test("stay shown while one in there is edited, on any level", async () => {
      await openTasks(withFinished());
      await openTop();
      await userEvent.click(putAway());
      await userEvent.click(titleOf("決定種什麼"));
      await expect.element(titleBox()).toHaveFocus();
      await userEvent.click(finished().getByRole("button", { name: "量長寬，修改標題" }));
      await expect.element(titleBox()).toHaveValue("量長寬");
      await expect.element(titleBox()).toHaveFocus();
      await userEvent.keyboard("囉");
      await userEvent.click(putAway());
      await expect.element(finished()).not.toBeInTheDocument();
      expect(document.querySelector(".task-title-box")).toBeNull();
    });

    test("one half edited goes on in the other layout and back", async () => {
      await openTasks(withFinished());
      await openTop();
      await userEvent.click(putAway());
      await userEvent.click(finished().getByRole("button", { name: "量長寬，修改標題" }));
      await expect.element(titleBox()).toHaveFocus();
      await userEvent.keyboard("{End}囉");
      await showOnPhone();
      await expect.element(page.getByRole("heading", { name: "任務" })).not.toBeInTheDocument();
      await expect.element(titleBox()).toHaveValue("量長寬囉");
      await showOnComputer();
      await expect.element(page.getByRole("heading", { name: "任務" })).toBeVisible();
      await expect.element(titleBox()).toHaveValue("量長寬囉");
      await expect.element(titleBox()).toHaveFocus();
    });
  });

  test("a new one half typed is there when the task is opened again, for each task", async () => {
    const app = await openTasks(balcony());
    await openTop();
    await userEvent.click(adding());
    await userEvent.keyboard("搭棚");
    await userEvent.click(titleOf("把東西買齊"));
    await expect.element(adding().first()).toHaveValue("");
    await userEvent.click(page.getByRole("heading", { name: "任務" }));
    await app.router.navigate({ to: "/" });
    await app.router.navigate({ to: "/tasks" });
    await openTop();
    await expect.element(adding()).toHaveValue("搭棚");
    // In the other layout and back, with the task still open.
    await showOnPhone();
    await showOnComputer();
    await userEvent.click(adding());
    await userEvent.keyboard("架{Enter}");
    await expect.element(adding()).toHaveValue("");
    expect((await saved(app, "搭棚架")).parent).toBe(taskOf(app.vault, "陽台種菜").id);
    await userEvent.keyboard("{Escape}");
    await openTop();
    await expect.element(adding()).toHaveValue("");
  });

  test("another device's change waits while one is edited, what is done here does not", async () => {
    const { vault } = await openTasks(balcony());
    await openTop();
    const reads = vi.spyOn(vault, "readNote");
    vault.writeOutside(
      TASKS,
      tasksFileText([
        ...storedFile(vault).tasks,
        storedTask("別處加的", { parent: taskOf(vault, "陽台種菜").id }),
      ]),
    );
    comeBack();
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await frame();
    await userEvent.click(boxIn(under("陽台種菜"), "第一次收成"));
    await expect.element(boxIn(under("陽台種菜"), "第一次收成")).toBeChecked();
    expect(subtaskRows()).not.toContain("別處加的");
    await userEvent.click(titleBox());
    await userEvent.keyboard("{Enter}");
    await openTop();
    expect(subtaskRows()).toContain("別處加的");
  });

  test("one another device changed meanwhile is edited as it is now, not as it is listed", async () => {
    const app = await openTasks(balcony());
    const { vault, clock } = app;
    await openTop();
    const reads = vi.spyOn(vault, "readNote");
    const set = { title: "訂大花盆", description: "要有排水孔" };
    vault.writeOutside(
      TASKS,
      tasksFileText(
        storedFile(vault).tasks.map((task) =>
          task.title === "訂花盆"
            ? {
                ...task,
                changes: [...task.changes, { id: "there", at: "2026-12-23T00:30:00.000Z", set }],
              }
            : task,
        ),
      ),
    );
    comeBack();
    await expect
      .poll(() => reads.mock.settledResults.map(({ type }) => type))
      .toContain("fulfilled");
    await frame();
    await userEvent.click(titleOf("訂花盆"));
    await expect.element(titleBox()).toHaveValue("訂大花盆");
    await userEvent.click(page.getByRole("textbox", { name: "說明" }).last());
    await userEvent.keyboard("{End}，三個");
    clock.advance(1000);
    await userEvent.click(titleBox());
    await userEvent.keyboard("{Enter}");
    const task = await saved(app, "訂大花盆");
    expect(task.description).toBe("要有排水孔，三個");
  });

  test("while tasks cannot be changed they can be seen, and none is added", async () => {
    const vault = vaultOf({
      [TASKS]: JSON.stringify({ version: 2, tasks: balcony() }),
    });
    await openAppOn(vault);
    await expect.element(page.getByRole("alert")).toBeVisible();
    await userEvent.click(titleOf("陽台種菜"));
    expect(subtaskRows()).toContain("種下第一批");
    await expect.element(adding()).not.toBeInTheDocument();
  });
});

describe("listed by its day", () => {
  /** Under each title in the list of groups, where the task belongs. */
  const belongs = () =>
    Array.from(document.querySelectorAll(".task-page .task-row"), (row) => [
      row.querySelector(".task-title")?.textContent,
      row.querySelector(".task-parents")?.textContent ?? "",
    ]);

  test("it says where it belongs; those on no day are only under their parent", async () => {
    await openTasks(balcony());
    expect(taskGroups()).toEqual([
      ["今天", "1", [["量長寬", "今天"]]],
      ["之後", "1", [["比較培養土", "明天"]]],
      [
        "沒排日期",
        "2",
        [
          ["繳電話費", "排日期"],
          ["陽台種菜", "排日期"],
        ],
      ],
    ]);
    expect(belongs()).toEqual([
      ["量長寬", "陽台種菜 › 把東西買齊"],
      ["比較培養土", "陽台種菜 › 把東西買齊"],
      ["繳電話費", ""],
      ["陽台種菜", ""],
    ]);
    await userEvent.click(page.getByRole("button", { name: "已完成" }));
    expect(finishedTasks().map(([title]) => title)).toEqual(["決定種什麼"]);
    expect(belongs()).toContainEqual(["決定種什麼", "陽台種菜"]);
  });

  test("a click on that opens the topmost, and the row it was in stays closed", async () => {
    await openTasks(balcony());
    await userEvent.click(
      page.getByRole("button", { name: "屬於「陽台種菜 › 把東西買齊」，打開" }).first(),
    );
    await expect.element(titleBox()).toHaveValue("陽台種菜");
    await expect.element(titleBox()).toHaveFocus();
    expect(document.querySelectorAll(".task-row[data-expanded]")).toHaveLength(1);
    // The same task twice on the page: only the row pressed opens.
    await userEvent.click(under("把東西買齊").getByRole("button", { name: "量長寬，修改標題" }));
    await expect.element(titleBox()).toHaveValue("量長寬");
    expect(document.querySelectorAll(".task-title-box")).toHaveLength(1);
  });

  test("a finished one above it is opened in 已完成", async () => {
    const top = storedTask("搬家", { status: "done" });
    await openTasks([top, storedTask("退租", { parent: top.id })]);
    // The one above being finished, it is listed though it is on no day.
    expect(belongs()).toEqual([["退租", "搬家"]]);
    await userEvent.click(page.getByRole("button", { name: "屬於「搬家」，打開" }));
    await expect.element(titleBox()).toHaveValue("搬家");
    await expect.element(titleBox()).toHaveFocus();
  });

  test("its parent deleted, it is a task like any other", async () => {
    const top = storedTask("搬家", { deleted: true });
    await openTasks([top, storedTask("退租", { parent: top.id })]);
    expect(belongs()).toEqual([["退租", ""]]);
  });

  test("in a daily note too, whose click goes to the task page", async () => {
    const { router } = await openTasks(balcony(), `/n/${encodeURIComponent("日記")}/2026-12-23.md`);
    expect(textsOf(".daily-tasks .task-parents")).toEqual(["陽台種菜 › 把東西買齊"]);
    await userEvent.click(page.getByRole("button", { name: /^屬於/ }));
    await expect.element(titleBox()).toHaveValue("陽台種菜");
    await expect.element(titleBox()).toHaveFocus();
    expect(router.state.location.href).toBe("/tasks?view=list");
    router.history.back();
    await expect.poll(() => textsOf(".daily-tasks .task-title")).toEqual(["量長寬"]);
  });

  test("a long path loses its middle first", async () => {
    const a = storedTask("陽台種菜");
    const b = storedTask("這一層的名稱很長很長".repeat(6), { parent: a.id });
    const c = storedTask("把東西買齊", { parent: b.id });
    await openTasks([a, b, c, storedTask("量長寬", { parent: c.id, day: "2026-12-23" })]);
    const parts = Array.from(document.querySelectorAll(".task-parents > span"));
    expect(parts.map(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth)).toEqual([
      false,
      true,
      false,
    ]);
    const row = document.querySelector(".task-row")?.getBoundingClientRect() ?? panic("no row");
    const last = parts.at(-1)?.getBoundingClientRect() ?? panic("no path");
    expect(last.right).toBeLessThanOrEqual(row.right);
  });
});

describe("in the phone layout", () => {
  test("a row says how many are done and where it belongs, whose tap opens the page of the one above", async () => {
    await showOnPhone();
    await openTasks(balcony());
    await expect.element(page.getByRole("img", { name: "4 個子任務，完成 1 個" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: /^屬於/ }).first());
    await expect.element(page.getByRole("heading", { name: "把東西買齊", level: 1 })).toBeVisible();
  });

  test("so it does from a daily note", async () => {
    await showOnPhone();
    const { router } = await openTasks(balcony(), `/n/${encodeURIComponent("日記")}/2026-12-23.md`);
    await userEvent.click(page.getByRole("button", { name: /^屬於/ }));
    await expect.element(page.getByRole("heading", { name: "把東西買齊", level: 1 })).toBeVisible();
    expect(router.state.location.pathname).toMatch(/^\/tasks\/t-/);
  });

  test("a subtask half edited in its row goes on on its page as the window gets narrow, and back", async () => {
    await openTasks(balcony());
    await openTop();
    await userEvent.click(titleOf("把東西買齊"));
    await userEvent.keyboard("{End}囉");
    await showOnPhone();
    await expect.element(page.getByRole("button", { name: /^陽台種菜/ })).not.toBeInTheDocument();
    await expect.element(titleBox()).toHaveValue("把東西買齊囉");
    await showOnComputer();
    await expect.element(page.getByRole("button", { name: /^繳電話費/ })).toBeVisible();
    await expect.element(titleBox()).toHaveValue("把東西買齊囉");
    await expect.element(titleBox()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(titleOf("把東西買齊囉")).toHaveFocus();
  });
});
