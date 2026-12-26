import { describe, expect, test } from "vitest";
import {
  finishedDay,
  groupTagged,
  groupTasks,
  openCount,
  tasksInWeek,
  tasksOn,
} from "./grouping.ts";
import { addTask, changeTask, emptyTasksFile, type TaskEdit, type TasksFile } from "./task.ts";

/** A file made of these tasks, a minute apart, each changed later as asked. */
const fileOf = (
  tasks: readonly (readonly [title: string, day: string | null, edits?: readonly TaskEdit[]])[],
): TasksFile => {
  let minutes = 0;
  const stamp = () => {
    minutes += 1;
    return { at: new Date(Date.UTC(2026, 11, 1, 0, minutes)), changeId: `c-${minutes}` };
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

const titles = (file: TasksFile, today = "2026-12-23", inPlace?: ReadonlySet<string>) => {
  const { today: now, later, undated, finished } = groupTasks(file, today, inPlace);
  const of = (tasks: typeof now) => tasks.map(({ title }) => title);
  return { today: of(now), later: of(later), undated: of(undated), finished: of(finished) };
};

test("open tasks go by their day: today or before first, later ones, then those with none", () => {
  const file = fileOf([
    ["今天乙", "2026-12-23"],
    ["明天", "2026-12-24"],
    ["過期", "2026-12-21"],
    ["沒日期舊", null],
    ["今天甲", "2026-12-23"],
    ["明年", "2027-01-05"],
    ["下週", "2026-12-28"],
    ["去年", "2025-12-31"],
    ["沒日期新", null],
  ]);
  expect(titles(file)).toEqual({
    today: ["去年", "過期", "今天乙", "今天甲"],
    later: ["明天", "下週", "明年"],
    undated: ["沒日期新", "沒日期舊"],
    finished: [],
  });
});

test("done and cancelled tasks are the finished ones, the last finished first; deleted ones are nowhere", () => {
  const file = fileOf([
    ["先取消", "2026-12-23", [{ status: "cancelled" }]],
    ["後完成", null, [{ status: "done" }]],
    ["刪除", null, [{ deleted: true }]],
    // Moved after it was done: that does not make it done later.
    ["最先完成", null, []],
    ["又打開", null, [{ status: "done" }, { status: "open" }]],
  ]);
  const early = changeTask(
    file,
    "最先完成",
    { status: "done" },
    {
      at: new Date(Date.UTC(2026, 11, 1, 0, 5, 30)),
      changeId: "c-early",
    },
  );
  const moved = changeTask(
    early,
    "最先完成",
    { day: "2026-12-30" },
    {
      at: new Date(Date.UTC(2026, 11, 9)),
      changeId: "c-moved",
    },
  );
  expect(titles(moved)).toEqual({
    today: [],
    later: [],
    undated: ["又打開"],
    finished: ["後完成", "先取消", "最先完成"],
  });
});

test("a group's number counts only what is still open", () => {
  const { tasks } = fileOf([
    ["甲", null],
    ["乙", null, [{ status: "done" }]],
    ["丙", null, [{ status: "cancelled" }]],
  ]);
  expect(openCount(tasks)).toBe(1);
});

test("a finished task kept in place is in the group of its day, where it would be open, and not among the finished", () => {
  const file = fileOf([
    ["甲", "2026-12-23"],
    ["乙", "2026-12-23", [{ status: "done" }]],
    ["丙", "2026-12-23"],
    // Moved once it was finished: it goes with its day.
    ["改期", null, [{ status: "cancelled" }, { day: "2026-12-28" }]],
    ["刪除", null, [{ status: "done" }, { deleted: true }]],
    ["早就完成", null, [{ status: "done" }]],
  ]);
  expect(titles(file, "2026-12-23", new Set(["乙", "改期", "刪除"]))).toEqual({
    today: ["甲", "乙", "丙"],
    later: ["改期"],
    undated: [],
    finished: ["早就完成"],
  });
});

test("one done that day and cancelled since stays among that day's", () => {
  const at = (day: number, id: string) => ({ at: new Date(2026, 11, day, 9), changeId: `c-${id}` });
  const done = changeTask(fileOf([["沒日期", null]]), "沒日期", { status: "done" }, at(21, "done"));
  const cancelled = changeTask(done, "沒日期", { status: "cancelled" }, at(23, "cancelled"));
  const on = (day: string) => tasksOn(cancelled, day, "2026-12-23").map(({ id }) => id);
  expect(on("2026-12-21")).toEqual(["沒日期"]);
  expect(on("2026-12-23")).toEqual([]);
});

test("a day has the tasks planned for it and those done on it, today the overdue ones too", () => {
  const at = (day: number) => new Date(2026, 11, day, 9);
  const file = fileOf([
    ["今天", "2026-12-23"],
    ["沒日期", null],
    ["過期", "2026-12-21"],
    ["明天", "2026-12-24"],
    ["遲完成", "2026-12-21"],
    ["遲取消", "2026-12-22"],
    ["早取消", "2026-12-23"],
    ["提早完成", "2026-12-28"],
    ["沒排就完成", null],
    ["刪除", "2026-12-23"],
  ]);
  const last = [
    ["遲完成", { status: "done" }, 23],
    ["遲取消", { status: "cancelled" }, 23],
    ["早取消", { status: "cancelled" }, 21],
    ["提早完成", { status: "done" }, 23],
    ["沒排就完成", { status: "done" }, 23],
    ["刪除", { deleted: true }, 23],
  ] as const;
  const now = last.reduce<TasksFile>(
    (changed, [id, edit, day]) =>
      changeTask(changed, id, edit, { at: at(day), changeId: `c-${id}` }),
    file,
  );
  const on = (day: string, today = "2026-12-23") => tasksOn(now, day, today).map(({ id }) => id);
  expect(on("2026-12-23")).toEqual([
    ...["過期", "遲完成", "遲取消"],
    ...["今天", "早取消", "沒排就完成"],
    "提早完成",
  ]);
  // Seen the day after, the ones overdue then are not of that day.
  expect(on("2026-12-23", "2026-12-24")).toEqual([
    "遲完成",
    "今天",
    "早取消",
    "沒排就完成",
    "提早完成",
  ]);
  // Seen any day: planned for it, whatever became of them.
  expect(on("2026-12-21")).toEqual(["過期", "遲完成"]);
  expect(on("2026-12-28")).toEqual(["提早完成"]);
});

describe("a subtask (子任務)", () => {
  const under = (parent: string): TaskEdit => ({ parent });

  test("on a day is in that day's group, and done among the finished; on none it is not listed", () => {
    const file = fileOf([
      ["陽台種菜", null],
      ["把東西買齊", null, [under("陽台種菜")]],
      ["量長寬", "2026-12-23", [under("把東西買齊")]],
      ["訂花盆", "2026-12-28", [under("把東西買齊")]],
      ["決定種什麼", null, [under("陽台種菜"), { status: "done" }]],
    ]);
    expect(titles(file)).toEqual({
      today: ["量長寬"],
      later: ["訂花盆"],
      undated: ["陽台種菜"],
      finished: ["決定種什麼"],
    });
    expect(tasksOn(file, "2026-12-23", "2026-12-23").map(({ title }) => title)).toEqual(["量長寬"]);
  });

  test("on no day is listed once one above it, at any level, is done or cancelled", () => {
    const file = (status: "done" | "cancelled") =>
      fileOf([
        ["陽台種菜", null, [{ status }]],
        ["把東西買齊", null, [under("陽台種菜")]],
        ["量長寬", null, [under("把東西買齊")]],
        ["決定種什麼", null, [under("陽台種菜"), { status: "done" }]],
      ]);
    for (const status of ["done", "cancelled"] as const) {
      expect(titles(file(status))).toMatchObject({ undated: ["量長寬", "把東西買齊"] });
    }
    // Finished on the page just now, that one is where it was, and they are under it.
    const inPlace = new Set(["陽台種菜"]);
    expect(titles(file("done"), "2026-12-23", inPlace)).toMatchObject({ undated: ["陽台種菜"] });
    // And one of them finished there stays where it is too.
    const ticked = titles(file("done"), "2026-12-23", new Set(["決定種什麼"]));
    expect(ticked.undated).toEqual(["決定種什麼", "量長寬", "把東西買齊"]);
  });

  test("whose parent is deleted is listed as any other task", () => {
    const file = fileOf([
      ["陽台種菜", null, [{ deleted: true }]],
      ["把東西買齊", null, [under("陽台種菜")]],
      ["量長寬", null, [under("把東西買齊")]],
    ]);
    expect(titles(file)).toMatchObject({ undated: ["把東西買齊"] });
  });
});

test("a day of a week has those planned for it, whatever became of them, and those with no day done on it", () => {
  const at = (day: number) => new Date(2026, 11, day, 9);
  const file = fileOf([
    ["沒排就完成", null],
    ["完成", "2026-12-21"],
    ["過期", "2026-12-21"],
    ["取消", "2026-12-21"],
    ["刪除", "2026-12-21"],
    ["沒排取消", null],
    ["沒日期", null],
    ["隔天", "2026-12-22"],
  ]);
  const now = (
    [
      ["沒排就完成", { status: "done" }, 21],
      ["完成", { status: "done" }, 22],
      ["取消", { status: "cancelled" }, 21],
      ["刪除", { deleted: true }, 21],
      ["沒排取消", { status: "cancelled" }, 21],
    ] as const
  ).reduce<TasksFile>(
    (changed, [id, edit, day]) =>
      changeTask(changed, id, edit, { at: at(day), changeId: `c-${id}` }),
    file,
  );
  const on = (day: string) => tasksInWeek(now, day).map(({ id }) => id);
  expect(on("2026-12-21")).toEqual(["沒排就完成", "完成", "過期", "取消"]);
  // Done on another day than it was planned for, it is not on that one too.
  expect(on("2026-12-22")).toEqual(["隔天"]);
  expect(on("2026-12-23")).toEqual([]);
});

test("those with a tag are in the same groups, a subtask on no day too", () => {
  const file = [
    ["今天 #春天", "2026-12-23"],
    ["之後 #春天", "2026-12-30"],
    ["別的", null],
    ["種菜", null],
    ["買土 #春天", null],
    ["做完 #春天", null],
    ["刪掉 #春天", null],
  ].reduce<TasksFile>(
    (tasks, [title, day], index) =>
      addTask(
        tasks,
        {
          id: title ?? "",
          title: title ?? "",
          day: day ?? null,
          parent: title === "買土 #春天" ? "種菜" : null,
        },
        { at: new Date(2026, 11, 20, index), changeId: `add-${index}` },
      ),
    fileOf([]),
  );
  const at = new Date(2026, 11, 23, 9);
  const done = changeTask(file, "做完 #春天", { status: "done" }, { at, changeId: "done" });
  const now = changeTask(done, "刪掉 #春天", { deleted: true }, { at, changeId: "gone" });
  const groups = groupTagged(now, "春天", "2026-12-23");
  expect(Object.values(groups).map((tasks) => tasks.map(({ id }) => id))).toEqual([
    ["今天 #春天"],
    ["之後 #春天"],
    ["買土 #春天"],
    ["做完 #春天"],
  ]);
});

describe("the day a task was finished on (完成日期)", () => {
  /** `fileOf` with each task last changed at noon on a day of December, where this device is. */
  const endedFile = (
    tasks: readonly (readonly [title: string, day: string | null, on: number, edit: TaskEdit])[],
  ): TasksFile =>
    tasks.reduce(
      (file, [title, , on, edit], index) =>
        changeTask(file, title, edit, {
          at: new Date(2026, 11, on, 12, index),
          changeId: `end-${on}-${index}`,
        }),
      fileOf([...new Map(tasks.map(([title, day]) => [title, day]))]),
    );
  const on = (file: TasksFile, day: string, today = "2026-12-23") =>
    tasksOn(file, day, today).map(({ title }) => title);

  test("is the one given, or where this device is the day of the change of status", () => {
    const file = endedFile([
      ["沒指定", null, 23, { status: "done" }],
      ["指定", null, 23, { status: "done", finishedOn: "2026-12-20" }],
    ]);
    expect(file.tasks.map((task) => finishedDay(task))).toEqual(["2026-12-23", "2026-12-20"]);
  });

  test("orders the finished ones, those of one day by when their status changed", () => {
    const file = endedFile([
      ["昨天甲", null, 22, { status: "done" }],
      ["今天才說是昨天", null, 23, { status: "cancelled", finishedOn: "2026-12-22" }],
      ["今天", null, 23, { status: "done" }],
      ["很久以前", null, 23, { status: "done", finishedOn: "2026-11-02" }],
    ]);
    expect(titles(file).finished).toEqual(["今天", "今天才說是昨天", "昨天甲", "很久以前"]);
  });

  test("is where a done task is in the daily notes and in the week", () => {
    const file = endedFile([
      ["排在前天", "2026-12-21", 23, { status: "done", finishedOn: "2026-12-22" }],
      ["沒排", null, 23, { status: "done", finishedOn: "2026-12-22" }],
    ]);
    expect(on(file, "2026-12-23")).toEqual([]);
    expect(on(file, "2026-12-22")).toEqual(["排在前天", "沒排"]);
    expect(on(file, "2026-12-21")).toEqual(["排在前天"]);
    const week = (day: string) => tasksInWeek(file, day).map(({ title }) => title);
    expect(week("2026-12-23")).toEqual([]);
    expect(week("2026-12-22")).toEqual(["沒排"]);
  });

  test("keeps a task cancelled since on the day it was done, unless its own is given", () => {
    const cancelled = (edit: TaskEdit) =>
      endedFile([
        ["做過", null, 21, { status: "done", finishedOn: "2026-12-20" }],
        ["做過", null, 23, { status: "cancelled", ...edit }],
      ]);
    expect(on(cancelled({}), "2026-12-20")).toEqual(["做過"]);
    expect(on(cancelled({}), "2026-12-21")).toEqual([]);
    expect(on(cancelled({ finishedOn: "2026-12-22" }), "2026-12-20")).toEqual([]);
  });

  test("takes an overdue task cancelled today off today's when it is another", () => {
    const cancelled = (edit: TaskEdit) =>
      endedFile([["過期", "2026-12-20", 23, { status: "cancelled", ...edit }]]);
    expect(on(cancelled({}), "2026-12-23")).toEqual(["過期"]);
    expect(on(cancelled({ finishedOn: "2026-12-22" }), "2026-12-23")).toEqual([]);
  });
});
