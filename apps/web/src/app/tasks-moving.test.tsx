// 移到…底下 (#561): a task put under another, or taken out.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  changesOf,
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

const TASKS = ".kushi/tasks.json";
const made = (minute: number) => new Date(Date.UTC(2026, 11, 20, 1, minute)).toISOString();

afterEach(unmountApps);

/** 陽台種菜 over 把東西買齊, with 量長寬 below it; 整理書櫃 and 買土, on no day; 繳電話費, today; 舊計畫, done. */
const balcony = () => {
  const top = storedTask("陽台種菜", {}, made(0));
  const buy = storedTask("把東西買齊", { parent: top.id, description: "先列清單" }, made(1));
  return [
    top,
    buy,
    storedTask("量長寬", { parent: buy.id }, made(2)),
    storedTask("整理書櫃", {}, made(3)),
    storedTask("買土", {}, made(4)),
    storedTask("繳電話費", { day: "2026-12-23" }, made(5)),
    storedTask("舊計畫", { status: "done" }, made(6)),
  ];
};
const openTasks = async (path = "/tasks") => {
  const vault = vaultOf({
    [TASKS]: tasksFileText(balcony()),
    "日記/2026-12-23.md": "喝咖啡。\n",
    ".kushi/settings.json": JSON.stringify({
      version: 1,
      changedAt: "2026-12-20T09:00:00.000Z",
      dailyNotes: { folder: "日記" },
    }),
  });
  const app = await openAppOn(vault, path);
  await expect.poll(taskTitles).toContain("繳電話費");
  return app;
};
type App = Awaited<ReturnType<typeof openTasks>>;

const box = (title: string) => page.getByRole("checkbox", { name: title, exact: true });
const titleOf = (title: string) =>
  page.getByRole("button", { name: new RegExp(`^${title}，(有說明，)?修改標題$`) });
const under = (title: string) => page.getByRole("list", { name: `「${title}」的子任務` });
const filter = () => page.getByRole("combobox", { name: "篩選任務" });
const choose = async (title: string) => {
  const row = page
    .getByRole("listitem")
    .filter({ has: box(title) })
    .last();
  await userEvent.hover(row);
  await userEvent.click(row.getByRole("button", { name: "這個任務的選單" }).first());
  await userEvent.click(page.getByRole("menuitem", { name: "移到…底下" }));
  await expect.element(filter()).toHaveFocus();
};
/** What the dialog lists, each its title, the tasks above it and what is said beside it. */
const listed = () =>
  Array.from(document.querySelectorAll("dialog[open] [role=option]"), (option) =>
    [".choice-dialog-title", ".choice-dialog-above", ".choice-dialog-note"].flatMap(
      (part) => option.querySelector(part)?.textContent ?? [],
    ),
  );
const saved = async ({ vault, clock }: App, title: string) => {
  clock.advance(1000);
  await expect.poll(() => changesOf(vault, title)).not.toEqual([]);
  return changesOf(vault, title);
};
const idOf = ({ vault }: App, title: string) =>
  storedFile(vault).tasks.find((task) => task.title === title)?.id ?? panic(`no ${title}`);
/** The titles in 沒排日期. */
const undated = () => textsOf(".task-group[aria-label^=沒排日期] > ul > .task-row > .task-title");

describe("on the task page", () => {
  test("⋯ lists what the task can go under, each with those above it; typing finds among them", async () => {
    await openTasks();
    await choose("陽台種菜");
    await expect
      .element(page.getByRole("dialog", { name: "把「陽台種菜」移到…底下" }))
      .toBeVisible();
    // Not itself, nor those below it, nor the done one.
    expect(listed()).toEqual([
      ["不放在任何任務底下", "目前的"],
      ["繳電話費"],
      ["買土"],
      ["整理書櫃"],
    ]);
    await userEvent.keyboard("{Escape}");
    await choose("買土");
    await userEvent.keyboard("買齊");
    expect(listed()).toEqual([
      ["把東西買齊", "陽台種菜"],
      ["量長寬", "陽台種菜 › 把東西買齊"],
    ]);
    expect(textsOf("dialog[open] mark")).toEqual(["買齊", "買齊"]);
    await userEvent.keyboard("沒有這個");
    await expect.element(page.getByText("沒有相符的任務")).toBeVisible();
  });

  test("moved, those below it go along, its description and day stay; the notice says where, and 復原 takes it back", async () => {
    const app = await openTasks();
    await choose("陽台種菜");
    await userEvent.keyboard("書櫃{Enter}");
    await expect.element(page.getByText("已把「陽台種菜」移到「整理書櫃」底下")).toBeVisible();
    // On no day, it is to be seen under the other now; the focus goes on.
    expect(undated()).toEqual(["買土", "整理書櫃"]);
    await expect.element(box("整理書櫃")).toHaveFocus();
    expect(await saved(app, "陽台種菜")).toEqual([{ parent: idOf(app, "整理書櫃") }]);
    expect(changesOf(app.vault, "把東西買齊")).toEqual([]);
    await userEvent.click(titleOf("整理書櫃"));
    await expect.element(under("把東西買齊").getByRole("checkbox")).toBeVisible();

    await userEvent.click(page.getByRole("button", { name: "復原" }));
    await expect.poll(undated).toContain("陽台種菜");
    expect(document.querySelector(".notice")).toBeNull();
    app.clock.advance(1000);
    await expect
      .poll(() => changesOf(app.vault, "陽台種菜"))
      .toEqual([{ parent: idOf(app, "整理書櫃") }, { parent: null }]);
  });

  test("a subtask can be taken out, to be a task of its own", async () => {
    const app = await openTasks();
    await userEvent.click(titleOf("陽台種菜"));
    await choose("把東西買齊");
    // Where it is now is said, and those it cannot go under are not there.
    expect(listed()).toEqual([
      ["不放在任何任務底下"],
      ["繳電話費"],
      ["買土"],
      ["整理書櫃"],
      ["陽台種菜", "目前的"],
    ]);
    await userEvent.click(page.getByRole("option", { name: "不放在任何任務底下" }));
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByText("已把「把東西買齊」拿出來，不放在任何任務底下"))
      .toBeVisible();
    await expect.poll(undated).toContain("把東西買齊");
    expect(document.activeElement).not.toBe(document.body);
    expect(await saved(app, "把東西買齊")).toEqual([{ parent: null }]);
    await userEvent.click(page.getByRole("button", { name: "把東西買齊，有說明，修改標題" }));
    await expect.element(under("把東西買齊").getByRole("checkbox")).toBeVisible();
  });

  test("a task that stays listed keeps the focus; Esc, or where it is already, changes nothing", async () => {
    const app = await openTasks();
    await choose("繳電話費");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    await choose("繳電話費");
    // The first: where it is.
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector(".notice")).toBeNull();
    await choose("繳電話費");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect.element(page.getByRole("button", { name: "屬於「買土」，打開" })).toBeVisible();
    const row = page.getByRole("listitem").filter({ has: box("繳電話費") });
    await expect.element(row.getByRole("button", { name: "這個任務的選單" })).toHaveFocus();
    expect(await saved(app, "繳電話費")).toEqual([{ parent: idOf(app, "買土") }]);
  });

  test("what is typed in the title is kept first", async () => {
    const app = await openTasks();
    await userEvent.click(titleOf("買土"));
    await userEvent.keyboard("和肥料");
    await choose("買土");
    await expect
      .element(page.getByRole("dialog", { name: "把「買土和肥料」移到…底下" }))
      .toBeVisible();
    await userEvent.keyboard("種菜{Enter}");
    await expect.element(page.getByText("已把「買土和肥料」移到「陽台種菜」底下")).toBeVisible();
    expect(await saved(app, "買土")).toEqual([
      { title: "買土和肥料" },
      { parent: idOf(app, "陽台種菜") },
    ]);
  });
});

test("in a daily note, it stays among the day's", async () => {
  const app = await openTasks(`/n/${encodeURIComponent("日記")}/2026-12-23.md`);
  await choose("繳電話費");
  await userEvent.keyboard("書櫃{Enter}");
  await expect.element(page.getByRole("button", { name: "屬於「整理書櫃」，打開" })).toBeVisible();
  expect(await saved(app, "繳電話費")).toEqual([{ parent: idOf(app, "整理書櫃") }]);
});

test("in the phone layout it is in the task's sheet", async () => {
  await showOnPhone();
  const app = await openTasks();
  await userEvent.click(page.getByRole("button", { name: /^買土/ }));
  await userEvent.click(page.getByRole("menuitem", { name: "移到…底下" }));
  await expect.element(filter()).toHaveFocus();
  // Seen, not only read out as the page's own heading is there.
  const heading = page.getByRole("heading", { name: "把「買土」移到…底下" }).element();
  expect(heading.getBoundingClientRect().height).toBeGreaterThan(10);
  await userEvent.click(page.getByRole("option", { name: /^陽台種菜/ }));
  await expect.element(page.getByText("已把「買土」移到「陽台種菜」底下")).toBeVisible();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(document.activeElement).not.toBe(document.body);
  expect(await saved(app, "買土")).toEqual([{ parent: idOf(app, "陽台種菜") }]);
});

describe("a task line in a note", () => {
  const TEXT = "- [ ] 買票 ^t-ticket\n- [ ] 牛奶\n正文";
  const openNote = async () => {
    const vault = vaultOf({
      "旅行.md": TEXT,
      [TASKS]: tasksFileText([
        { ...storedTask("買票"), id: "t-ticket" },
        { ...storedTask("去京都"), id: "t-trip" },
      ]),
    });
    const app = await openAppOn(vault, `/n/${encodeURIComponent("旅行")}.md`);
    await expect.poll(() => document.querySelector(".kushi-task-tag")).not.toBeNull();
    return app;
  };
  const pressTag = async () => {
    const tag = document.querySelector(".kushi-task-tag") ?? panic("no tag");
    const { left, right, top, bottom } = tag.getBoundingClientRect();
    await mouse.click((left + right) / 2 + 4, (top + bottom) / 2);
  };

  test.each(["a computer", "a phone"])("goes under a task from its menu, on %s", async (where) => {
    if (where === "a phone") await showOnPhone();
    const app = await openNote();
    await pressTag();
    await userEvent.click(page.getByRole("menuitem", { name: "移到…底下" }));
    await expect.element(filter()).toHaveFocus();
    expect(listed()).toEqual([["不放在任何任務底下", "目前的"], ["去京都"]]);
    await userEvent.keyboard("京都{Enter}");
    await expect.element(page.getByText("已把「買票」移到「去京都」底下")).toBeVisible();
    expect(await saved(app, "買票")).toEqual([{ parent: "t-trip" }]);
    app.clock.advance(1000);
    expect(app.vault.textOf("旅行.md")).toBe(TEXT);
  });
});
