import { expect, test } from "vitest";
import { findTasks, type TaskQuery } from "./finding.ts";
import { addTask, changeTask, emptyTasksFile, type TaskEdit, type TasksFile } from "./task.ts";

/** A task by its title, the day it is on, and what was done to it later, hour by hour. */
type Made = readonly [title: string, day: string | null, edits?: readonly TaskEdit[]];

/** A file made of these tasks, an hour apart from 2026-12-01T01:00Z on, then changed in turn. */
const fileOf = (tasks: readonly Made[]): TasksFile => {
  let hours = 0;
  const stamp = () => {
    hours += 1;
    return { at: new Date(Date.UTC(2026, 11, 1, hours)), changeId: `c-${hours}` };
  };
  const added = tasks.reduce(
    (file, [title, day]) => addTask(file, { id: title, title, day }, stamp()),
    emptyTasksFile,
  );
  return tasks.reduce(
    (file, [title, , edits = []]) =>
      edits.reduce((last, edit) => changeTask(last, title, edit, stamp()), file),
    added,
  );
};

const found = (file: TasksFile, query: TaskQuery) =>
  findTasks(file, query).map(({ title }) => title);

test("open ones come by day, those with none after them, the newest first, and finished ones last", () => {
  const file = fileOf([
    ["先完成", "2026-12-01", [{ status: "done" }]],
    ["沒日期舊", null],
    ["明年", "2027-01-05"],
    ["後取消", null, [{ status: "cancelled" }]],
    ["過期", "2026-11-21"],
    ["沒日期新", null],
    ["同一天後加的", "2026-11-21"],
    ["上個世紀", "1999-12-31"],
  ]);
  const open = ["上個世紀", "過期", "同一天後加的", "明年", "沒日期新", "沒日期舊"];
  expect(found(file, { status: ["open"] })).toEqual(open);
  expect(found(file, { status: ["cancelled", "done", "open"] })).toEqual([
    ...open,
    "後取消",
    "先完成",
  ]);
  expect(found(file, { status: ["done"] })).toEqual(["先完成"]);
});

test("deleted ones are never found", () => {
  const file = fileOf([
    ["刪掉的", null, [{ deleted: true }]],
    ["完成後刪掉的", null, [{ status: "done" }, { deleted: true }]],
    ["刪掉又復原的", null, [{ deleted: true }, { deleted: false }]],
  ]);
  expect(found(file, { status: ["open", "done", "cancelled"] })).toEqual(["刪掉又復原的"]);
});

test("a range of days takes in both ends, may have one, and leaves out those on no day", () => {
  const file = fileOf([
    ["沒日期", null],
    ["23", "2026-12-23"],
    ["24", "2026-12-24"],
    ["25", "2026-12-25"],
    ["26", "2026-12-26"],
  ]);
  const status = ["open"] as const;
  expect(found(file, { status, dayFrom: "2026-12-24", dayTo: "2026-12-25" })).toEqual(["24", "25"]);
  expect(found(file, { status, dayFrom: "2026-12-25" })).toEqual(["25", "26"]);
  expect(found(file, { status, dayTo: "2026-12-24" })).toEqual(["23", "24"]);
  expect(found(file, { status, undated: true })).toEqual(["沒日期"]);
});

test("a time range takes in its start, not its end, by when a task last became done or cancelled", () => {
  // Made at 01:00 to 03:00, then changed at 04:00, 05:00, 06:00 and 07:00.
  const file = fileOf([
    ["四點完成，五點改名", null, [{ status: "done" }, { title: "四點完成" }]],
    ["六點取消", null, [{ status: "cancelled" }]],
    ["七點完成", null, [{ status: "done" }]],
  ]);
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 1, hour));
  const status = ["done", "cancelled"] as const;
  expect(found(file, { status, finishedFrom: at(4), finishedBefore: at(6) })).toEqual(["四點完成"]);
  expect(found(file, { status, finishedFrom: at(6) })).toEqual(["七點完成", "六點取消"]);
  expect(found(file, { status, finishedBefore: at(7) })).toEqual(["六點取消", "四點完成"]);
});

test("subtasks on no day are found too, though the task page has them only under their parent", () => {
  const file = fileOf([
    ["陽台種菜", null],
    ["把東西買齊", null, [{ parent: "陽台種菜" }]],
  ]);
  expect(found(file, { status: ["open"] })).toEqual(["把東西買齊", "陽台種菜"]);
  expect(found(file, { status: ["open"], undated: true })).toHaveLength(2);
});

test("those right under one task, whatever their day", () => {
  const file = fileOf([
    ["種菜", null],
    ["買土", null, [{ parent: "種菜" }]],
    ["買盆", "2026-12-24", [{ parent: "種菜" }]],
    ["挑盆", null, [{ parent: "買盆" }]],
  ]);
  expect(found(file, { status: ["open"], parent: "種菜" })).toEqual(["買盆", "買土"]);
});

test("those with a tag are found whatever its case, with all the rest of the query", () => {
  const file = fileOf([
    ["讀完 #Book", null],
    ["還書 #重要 #book", "2026-12-24"],
    ["買 #bookshelf", null],
    ["寫心得 #book", null, [{ status: "done" }]],
  ]);
  expect(found(file, { status: ["open"], tag: "book" })).toEqual([
    "還書 #重要 #book",
    "讀完 #Book",
  ]);
  expect(found(file, { status: ["open"], tag: "BOOK", undated: true })).toEqual(["讀完 #Book"]);
  expect(found(file, { status: ["done"], tag: "book" })).toEqual(["寫心得 #book"]);
});
