import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { showKeyboard, showOnPhone, textsOf, unmountApps } from "./testing.tsx";
import {
  openAppOn,
  storedFile,
  storedTask,
  tasksFileText,
  taskTags,
  taskTitles,
  vaultOf,
} from "./tasks/testing.ts";

beforeEach(() => showOnPhone());
afterEach(() => {
  unmountApps();
  vi.restoreAllMocks();
});

const openTasks = async () => {
  const app = await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("修腳踏車煞車 #2026-12", { day: "2026-12-28" }),
        storedTask("訂旅館 #重要 #2026-12"),
      ]),
    }),
  );
  await expect.poll(taskTitles).not.toEqual([]);
  return app;
};
const list = () => page.getByRole("listbox", { name: "標籤" });

test("the tags are in the row after the title, not in the name of the button it is", async () => {
  await openTasks();
  expect(taskTitles()).toEqual(["修腳踏車煞車", "訂旅館"]);
  expect(taskTags()).toEqual([["#2026-12"], ["#重要", "#2026-12"]]);
  await expect.element(page.getByRole("button", { name: "訂旅館", exact: true })).toBeVisible();
  const [title, tag] = [".task-title", ".task-tag"].map(
    (part) => document.querySelector(part)?.getBoundingClientRect() ?? panic(`no ${part}`),
  );
  expect(tag?.left).toBeGreaterThan(title?.right ?? 0);
  expect(tag?.top).toBeLessThan(title?.bottom ?? 0);
});

test("新增任務 lists the tags over the keyboard, and a tap puts one in", async () => {
  const { vault, clock } = await openTasks();
  await userEvent.click(page.getByRole("button", { name: "新增任務", exact: true }));
  const box = page.getByRole("dialog", { name: "新增任務" }).getByRole("textbox");
  await expect.element(box).toHaveFocus();
  await showKeyboard(300);
  await userEvent.keyboard("買燈泡 #2");
  await expect.element(list()).toBeVisible();
  const bottom = document.querySelector(".tag-suggestions")?.getBoundingClientRect().bottom;
  expect(bottom).toBeLessThanOrEqual(window.visualViewport?.height ?? 0);
  await userEvent.click(page.getByRole("option", { name: "#2026-12，2 個未完成" }));
  await expect.element(box).toHaveValue("買燈泡 #2026-12 ");
  await expect.element(box).toHaveFocus();
  await userEvent.click(page.getByRole("button", { name: "新增", exact: true }));
  clock.advance(1000);
  await expect
    .poll(() => storedFile(vault).tasks.map(({ title }) => title))
    .toContain("買燈泡 #2026-12");
});

test("one that is done is struck through, whether it has tags or not", async () => {
  await openAppOn(
    vaultOf({
      ".kushi/tasks.json": tasksFileText([
        storedTask("買票", { day: "2026-12-23" }),
        storedTask("打包 #旅行", { day: "2026-12-23" }),
      ]),
    }),
  );
  await userEvent.click(page.getByRole("checkbox", { name: "買票" }));
  await userEvent.click(page.getByRole("checkbox", { name: "打包" }));
  await expect
    .poll(() =>
      Array.from(
        document.querySelectorAll(".task-title"),
        (title) => getComputedStyle(title).textDecorationLine,
      ),
    )
    .toEqual(["line-through", "line-through"]);
});

test("a task's page has the whole title to type in, and lists the tags there too", async () => {
  await openTasks();
  await userEvent.click(page.getByRole("button", { name: "訂旅館", exact: true }));
  const box = page.getByRole("textbox", { name: "任務的標題" });
  await userEvent.click(page.getByRole("heading", { level: 1 }).getByRole("button"));
  await expect.element(box).toHaveValue("訂旅館 #重要 #2026-12");
  await userEvent.click(box);
  await userEvent.keyboard("{Control>}{End}{/Control} #");
  await expect.element(list()).toBeVisible();
  expect(textsOf(".tag-suggestions .tag-option")).toEqual(["#2026-122", "#重要1"]);
  // The list alone, not the typing.
  await userEvent.keyboard("{Escape}");
  await expect.element(list()).not.toBeInTheDocument();
  await expect.element(box).toBeVisible();
});
