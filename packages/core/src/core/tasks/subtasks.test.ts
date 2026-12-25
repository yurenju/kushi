import { expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { openBelow, subtasksIn } from "./subtasks.ts";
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
const the = (file: TasksFile, id: string) =>
  file.tasks.find((task) => task.id === id) ?? panic(`no ${id}`);

const balcony = fileOf(
  ["陽台種菜"],
  ["把東西買齊", "陽台種菜"],
  ["種下第一批", "陽台種菜"],
  ["量長寬", "把東西買齊"],
);

const under = (file: TasksFile, id: string) =>
  subtasksIn(file)
    .under(the(file, id))
    .map(({ title }) => title);
const below = (file: TasksFile, id: string) =>
  subtasksIn(file)
    .below(the(file, id))
    .map(({ title }) => title);
const above = (file: TasksFile, id: string) =>
  subtasksIn(file)
    .above(the(file, id))
    .map(({ title }) => title);

test("a task has those right under it, in the order they were made, and those above it, the topmost first", () => {
  // The file may have them in another order, as another program may write it.
  const file = { ...balcony, tasks: balcony.tasks.toReversed() };
  expect(under(file, "陽台種菜")).toEqual(["把東西買齊", "種下第一批"]);
  expect(under(file, "量長寬")).toEqual([]);
  expect(below(file, "陽台種菜")).toEqual(["把東西買齊", "種下第一批", "量長寬"]);
  expect(above(file, "量長寬")).toEqual(["陽台種菜", "把東西買齊"]);
  expect(above(file, "陽台種菜")).toEqual([]);
});

test("under a task that is deleted, or not there, it is under none, until that is back", () => {
  const deleted = edit(balcony, "把東西買齊", { deleted: true });
  expect(above(deleted, "量長寬")).toEqual([]);
  expect(under(deleted, "陽台種菜")).toEqual(["種下第一批"]);
  // So it is not below what that was under.
  expect(below(deleted, "陽台種菜")).toEqual(["種下第一批"]);
  expect(above(edit(deleted, "把東西買齊", { deleted: false }), "量長寬")).toEqual([
    "陽台種菜",
    "把東西買齊",
  ]);
  expect(above(fileOf(["孤兒", "不在"]), "孤兒")).toEqual([]);
});

test("how many are done counts those right under it, the cancelled ones not", () => {
  const file = fileOf(
    ["陽台種菜"],
    ["決定種什麼", "陽台種菜"],
    ["把東西買齊", "陽台種菜"],
    ["量長寬", "把東西買齊"],
    ["種下第一批", "陽台種菜"],
    ["第一次收成", "陽台種菜"],
    ["搭棚架", "陽台種菜"],
  );
  const progress = (from: TasksFile, id = "陽台種菜") => subtasksIn(from).progressOf(the(from, id));
  const some = edit(edit(file, "決定種什麼", { status: "done" }), "搭棚架", {
    status: "cancelled",
  });
  expect(progress(some)).toEqual({ done: 1, all: 4 });
  expect(progress(some, "把東西買齊")).toEqual({ done: 0, all: 1 });
  // None, or none but cancelled ones: there is nothing to say.
  expect(progress(some, "量長寬")).toBeUndefined();
  expect(progress(edit(some, "量長寬", { status: "cancelled" }), "把東西買齊")).toBeUndefined();
});

test("those still to do are found on every level, also under a finished one, not under a deleted one", () => {
  const open = (file: TasksFile, id = "陽台種菜") => openBelow(file, id).map(({ title }) => title);
  expect(open(balcony)).toEqual(["把東西買齊", "種下第一批", "量長寬"]);
  const some = edit(balcony, "把東西買齊", { status: "done" });
  expect(open(some)).toEqual(["種下第一批", "量長寬"]);
  expect(open(edit(some, "種下第一批", { status: "cancelled" }))).toEqual(["量長寬"]);
  const deleted = edit(balcony, "把東西買齊", { deleted: true });
  expect(open(deleted)).toEqual(["種下第一批"]);
  expect(open(deleted, "把東西買齊")).toEqual([]);
});
