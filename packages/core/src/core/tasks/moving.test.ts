import { expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { parentSearch } from "./moving.ts";
import { addTask, changeTask, emptyTasksFile, type TaskEdit, type TasksFile } from "./task.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 9, minute));

/** A file with a task made for each, a minute after the last: its title, and the one it is under. */
const fileOf = (...made: readonly (readonly [title: string, parent?: string])[]): TasksFile =>
  made.reduce(
    (file, [title, parent = null], index) =>
      addTask(
        file,
        { id: title, title, day: null, parent },
        { at: at(index), changeId: `made-${title}` },
      ),
    emptyTasksFile,
  );
const edit = (file: TasksFile, id: string, set: TaskEdit) =>
  changeTask(file, id, set, { at: at(30), changeId: `${id}-${JSON.stringify(set)}` });

const balcony = fileOf(
  ["陽台種菜"],
  ["把東西買齊", "陽台種菜"],
  ["量長寬", "把東西買齊"],
  ["整理書櫃"],
  ["買收納盒", "整理書櫃"],
);
/** What is listed for `query`, each as it is written there: those above it, its title. */
const listed = (file: TasksFile, id: string, query = "") =>
  parentSearch(file, id, "不放在任何任務底下")
    .search(query)
    .found.map(({ item }) =>
      item.parent === null ? "—" : `${item.above === "" ? "" : `${item.above} › `}${item.title}`,
    );

test("a task can go under none, first, and under any other but itself and those below it", () => {
  expect(listed(balcony, "把東西買齊")).toEqual([
    "—",
    "整理書櫃 › 買收納盒",
    "整理書櫃",
    "陽台種菜",
  ]);
  expect(listed(balcony, "陽台種菜")).toEqual(["—", "整理書櫃 › 買收納盒", "整理書櫃"]);
});

test("nor under one that is done, cancelled or deleted", () => {
  const some = edit(edit(balcony, "整理書櫃", { status: "done" }), "陽台種菜", {
    status: "cancelled",
  });
  expect(listed(some, "量長寬")).toEqual(["—", "整理書櫃 › 買收納盒", "陽台種菜 › 把東西買齊"]);
  expect(listed(edit(some, "買收納盒", { deleted: true }), "量長寬")).toEqual([
    "—",
    "陽台種菜 › 把東西買齊",
  ]);
});

test("nor under one that is below it only by way of a deleted one: the move would not be made", () => {
  const file = edit(balcony, "把東西買齊", { deleted: true });
  expect(listed(file, "陽台種菜")).not.toContain("量長寬");
  // What it guards against.
  const moved = edit(file, "陽台種菜", { parent: "量長寬" });
  expect(moved.tasks.find(({ id }) => id === "陽台種菜") ?? panic("gone")).toHaveProperty(
    "parent",
    null,
  );
});

test("what is typed is found in the title, or in those above it, which come after", () => {
  const file = fileOf(["陽台種菜"], ["買土", "陽台種菜"], ["整理陽台"], ["繳電話費"]);
  expect(listed(file, "繳電話費", "陽台")).toEqual(["陽台種菜", "整理陽台", "陽台種菜 › 買土"]);
  expect(listed(file, "繳電話費", "陽台 買")).toEqual(["陽台種菜 › 買土"]);
  expect(listed(file, "繳電話費", "不放")).toEqual(["—"]);
  expect(listed(file, "繳電話費", "電話")).toEqual([]);
});

test("one with tags is found by them, and shown by its name only", () => {
  const file = fileOf(["陽台種菜 #居家"], ["買土 #採購", "陽台種菜 #居家"], ["繳電話費"]);
  expect(listed(file, "繳電話費", "#居家")).toEqual(["陽台種菜"]);
  expect(listed(file, "繳電話費", "採購")).toEqual(["陽台種菜 › 買土"]);
});

test("where it is now is said, under none too", () => {
  const current = (file: TasksFile, id: string) =>
    parentSearch(file, id, "不放在任何任務底下")
      .search("")
      .found.flatMap(({ item }) => (item.current ? [item.parent] : []));
  expect(current(balcony, "量長寬")).toEqual(["把東西買齊"]);
  expect(current(balcony, "陽台種菜")).toEqual([null]);
  // Under a deleted one it is shown under none, but can be taken out for good.
  expect(current(edit(balcony, "把東西買齊", { deleted: true }), "量長寬")).toEqual([]);
});
