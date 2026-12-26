import { describe, expect, test } from "vitest";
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
  const at = (hour: number) => ({ at: new Date(Date.UTC(2026, 11, 1, hour)), offset: 0 });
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

describe("tasks given the day they were finished on (完成日期)", () => {
  // Done on 2026-12-01 from 04:00 UTC on, an hour apart.
  const file = fileOf([
    ["十一月", null, [{ status: "done", finishedOn: "2026-11-20" }]],
    ["前一天", null, [{ status: "cancelled", finishedOn: "2026-11-30" }]],
    ["當天", null, [{ status: "done" }]],
  ]);
  const status = ["done", "cancelled"] as const;
  const HOUR = 3_600_000;
  const moment = (iso: string, hours = 8) => ({ at: new Date(iso), offset: hours * HOUR });

  test("are found by that whole day where the query is, when any of it is in the range", () => {
    const day = {
      finishedFrom: moment("2026-11-30T00:00:00+08:00"),
      finishedBefore: moment("2026-12-01T00:00:00+08:00"),
    };
    expect(found(file, { status, ...day })).toEqual(["前一天"]);
    // Its last minute, and its first, are enough.
    expect(found(file, { status, finishedFrom: moment("2026-11-30T23:59:00+08:00") })).toEqual([
      "當天",
      "前一天",
    ]);
    expect(found(file, { status, finishedFrom: moment("2026-12-01T00:00:00+08:00") })).toEqual([
      "當天",
    ]);
    expect(found(file, { status, finishedBefore: moment("2026-11-30T00:01:00+08:00") })).toEqual([
      "前一天",
      "十一月",
    ]);
    expect(found(file, { status, finishedBefore: moment("2026-11-30T00:00:00+08:00") })).toEqual([
      "十一月",
    ]);
  });

  test("the same moment is of another day in another time zone", () => {
    // 16:00 on the 30th in UTC, 00:00 on the 1st at +08:00.
    const at = "2026-11-30T16:00:00Z";
    expect(found(file, { status, finishedFrom: moment(at, 0) })).toContain("前一天");
    expect(found(file, { status, finishedFrom: moment(at, 8) })).not.toContain("前一天");
  });

  test("none are in a range with nothing in it", () => {
    const none = moment("2026-11-30T12:00:00+08:00");
    expect(found(file, { status, finishedFrom: none, finishedBefore: none })).toEqual([]);
  });

  test("are in order with the others by the days where the query is", () => {
    // Done at 20:00 UTC on the 1st: on the 2nd at +08:00.
    const late = changeTask(
      addTask(
        changeTask(
          addTask(
            emptyTasksFile,
            { id: "指定二日", title: "指定二日", day: null },
            { at: new Date("2026-12-01T01:00:00Z"), changeId: "a" },
          ),
          "指定二日",
          { status: "done", finishedOn: "2026-12-02" },
          { at: new Date("2026-12-01T19:00:00Z"), changeId: "b" },
        ),
        { id: "晚上", title: "晚上", day: null },
        { at: new Date("2026-12-01T02:00:00Z"), changeId: "c" },
      ),
      "晚上",
      { status: "done" },
      { at: new Date("2026-12-01T20:00:00Z"), changeId: "d" },
    );
    const from = "2026-12-01T00:00:00Z";
    expect(found(late, { status, finishedFrom: moment(from, 8) })).toEqual(["晚上", "指定二日"]);
    expect(found(late, { status, finishedFrom: moment(from, 0) })).toEqual(["指定二日", "晚上"]);
  });
});
