import { expect, test } from "vitest";
import { addTask, changeTask, emptyTasksFile, type TaskEdit, type TasksFile } from "./task.ts";
import { tasksForDay } from "./tasks-for-day.ts";

const TODAY = "2027-01-02";
const at = (minute: number) => new Date(Date.UTC(2026, 11, 23, 9, minute));

type Made = readonly [title: string, more?: { readonly day?: string; readonly parent?: string }];
/** A file with a task made for each, a minute after the last, its title its ID. */
const fileOf = (...made: readonly Made[]): TasksFile =>
  made.reduce(
    (file, [title, { day = null, parent = null } = {}], index) =>
      addTask(
        file,
        { id: title, title, day, parent },
        { at: at(index), changeId: `made-${title}` },
      ),
    emptyTasksFile,
  );
const edit = (file: TasksFile, id: string, set: TaskEdit) =>
  changeTask(file, id, set, { at: at(50), changeId: `${id}-${JSON.stringify(set)}` });

const found = (file: TasksFile, query: string, day = TODAY) =>
  tasksForDay(file, day, TODAY)
    .search(query)
    .map(({ id }) => id);

const moving = fileOf(
  ["搬家"],
  ["打包廚房", { parent: "搬家" }],
  ["買紙箱", { parent: "打包廚房", day: "2027-01-05" }],
  ["找搬家公司", { parent: "搬家" }],
  ["買牛奶"],
);

test("only those still to do are found, subtasks and those on other days too", () => {
  const file = fileOf(
    ["買票"],
    ["買菜", { parent: "買票", day: "2027-01-09" }],
    ["買米"],
    ["買鹽"],
    ["買糖"],
  );
  const some = edit(
    edit(edit(file, "買米", { status: "done" }), "買鹽", { status: "cancelled" }),
    "買糖",
    { deleted: true },
  );
  expect(found(some, "買")).toEqual(["買票", "買菜"]);
});

test("each word is in the title or the name of one above, one at least in the title", () => {
  expect(found(moving, "搬家 紙箱")).toEqual(["買紙箱"]);
  // Not all that is under it.
  expect(found(moving, "搬家")).toEqual(["搬家", "找搬家公司"]);
  expect(found(moving, "搬家 廚房 箱")).toEqual(["買紙箱"]);
  expect(found(moving, "搬家 牛奶")).toEqual([]);
});

test("whatever the case and the width; nothing for no word at all", () => {
  const file = fileOf(["讀 ＡＢＣ 手冊"]);
  expect(found(file, "abc")).toEqual(["讀 ＡＢＣ 手冊"]);
  expect(found(file, "")).toEqual([]);
  expect(found(file, " 、 ")).toEqual([]);
});

test("those on no day first, then those on another, those on the list last, each by how well they match", () => {
  const file = fileOf(
    ["買東西今天", { day: TODAY }],
    ["買東西過期", { day: "2026-12-31" }],
    ["買東西週五", { day: "2027-01-08" }],
    ["要買東西嗎"],
    ["買東西的錢"],
    ["買東西"],
  );
  expect(found(file, "買東西")).toEqual([
    "買東西",
    "買東西的錢",
    "要買東西嗎",
    "買東西週五",
    "買東西過期",
  ]);
  expect(found(file, "買東西 過期")).toEqual(["買東西過期"]);
  // On another day's list an overdue one is not.
  expect(found(file, "買東西", "2027-01-08").slice(3)).toEqual(["買東西過期", "買東西今天"]);
});

test("whether one is on the list of the day already", () => {
  const file = fileOf(
    ["今天", { day: TODAY }],
    ["過期", { day: "2026-12-31" }],
    ["週五", { day: "2027-01-08" }],
    ["沒排"],
  );
  const listed = (day: string) => {
    const { isListed } = tasksForDay(file, day, TODAY);
    return file.tasks.filter(isListed).map(({ id }) => id);
  };
  expect(listed(TODAY)).toEqual(["今天", "過期"]);
  expect(listed("2026-12-31")).toEqual(["過期"]);
  expect(listed("2027-01-08")).toEqual(["週五"]);
});

test("what matched is marked in the name without its tags, and in the names above", () => {
  const file = fileOf(["搬家 #大事"], ["買 #家 紙箱", { parent: "搬家 #大事" }]);
  const search = tasksForDay(file, TODAY, TODAY);
  const [task] = search.search("紙箱 搬");
  const shown = task && search.shown(task, "紙箱 搬");
  expect(shown).toMatchObject({ name: "買 紙箱", above: "搬家" });
  expect(shown?.matches).toEqual([{ from: 2, to: 4 }]);
  expect(shown?.aboveMatches).toEqual([{ from: 0, to: 1 }]);
});
