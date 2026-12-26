import { describe, expect, test } from "vitest";
import {
  completionsOf,
  findTags,
  rangesInName,
  tagsBeside,
  tagOf,
  tagsIn,
  taskName,
  typedTagAt,
  usedTags,
  withTag,
} from "./tags.ts";
import { addTask, changeTask, emptyTasksFile, type TasksFile } from "./task.ts";

test.each([
  ["修腳踏車煞車 #2026-12", ["2026-12"]],
  ["#重要 訂車票 #2026-12 #家/陽台 #a_b", ["重要", "2026-12", "家/陽台", "a_b"]],
  // Punctuation ends one, full-width too; then the next character starts nothing.
  ["買菜 #重要，明天 #家裡。 #急!", ["重要", "家裡", "急"]],
  ["買菜 #重要#家裡 (#不算)", ["重要"]],
  ["全形空白　#旅行　出發", ["旅行"]],
  ["回報 #593 和 #１２", []],
  ["#593a #5-3 #2026", ["593a", "5-3"]],
  ["看 https://example.com/a#top 和 C# 和 a#b", []],
  ["# 標題 ## #", []],
  // The emoji of the key, a `#` and two marks.
  ["#\uFE0F\u20E3 撥分機", []],
  ["澆花 #🌱 #👩‍🌾陽台 #👍🏽 #🇹🇼 #Café", ["🌱", "👩‍🌾陽台", "👍🏽", "🇹🇼", "Café"]],
  // The same one, whatever its case: as it was typed first.
  ["讀 #Book #book #BOOK", ["Book"]],
])("the tags in 「%s」", (title, tags) => {
  expect(tagsIn(title)).toEqual(tags);
});

describe("a task's name", () => {
  test.each([
    ["修腳踏車煞車 #2026-12", "修腳踏車煞車", ["2026-12"]],
    ["#重要 訂 #2026-12 車票", "訂 車票", ["重要", "2026-12"]],
    ["買菜 #重要，明天", "買菜，明天", ["重要"]],
    ["沒有標籤  的  #593", "沒有標籤  的  #593", []],
    // Nothing but tags: they are the name.
    ["#2026-12 #重要", "#2026-12 #重要", []],
    ["#重要！", "#重要！", []],
  ])("of 「%s」 is 「%s」, with its tags beside it", (title, name, beside) => {
    expect(taskName({ title })).toBe(name);
    expect(tagsBeside({ title, tags: tagsIn(title) })).toEqual(beside);
  });

  test("what is found in the title is where that is in the name, or nowhere", () => {
    const title = "#重要 訂 #2026-12 車票";
    const at = (text: string) => {
      const from = title.indexOf(text);
      return { from, to: from + text.length };
    };
    const inName = (text: string) =>
      rangesInName(title, [at(text)]).map(({ from, to }) => taskName({ title }).slice(from, to));
    expect(inName("車票")).toEqual(["車票"]);
    expect(inName("訂")).toEqual(["訂"]);
    expect(inName("2026")).toEqual([]);
    expect(inName("訂 #2026-12 車")).toEqual(["訂", " 車"]);
  });
});

test("a tag is added at the end, once, and to nothing blank", () => {
  expect(withTag("買菜 ", "2026-12")).toBe("買菜 #2026-12");
  expect(withTag("買菜 #家裡", "2026-12")).toBe("買菜 #家裡 #2026-12");
  expect(withTag("#Book 讀完", "book")).toBe("#Book 讀完");
  expect(withTag("  ", "2026-12")).toBe("  ");
});

const fileOf = (...titles: readonly string[]): TasksFile =>
  titles.reduce(
    (file, title, index) =>
      addTask(
        file,
        { id: `t-${index}`, title, day: null },
        { at: new Date(Date.UTC(2026, 11, 23, 9, index)), changeId: `c-${index}` },
      ),
    emptyTasksFile,
  );
const edited = (file: TasksFile, id: string, edit: Parameters<typeof changeTask>[2]) =>
  changeTask(file, id, edit, { at: new Date(Date.UTC(2026, 11, 24)), changeId: `${id}-edited` });

describe("the tags in use", () => {
  const some = fileOf(
    "甲 #2026-11 #Book",
    "乙 #2026-12 #book",
    "丙 #2026-12",
    "丁 #舊的",
    "戊 #刪",
  );

  test("those of the most tasks to do first, then the last by name; only finished ones' at the end", () => {
    const file = edited(edited(some, "t-3", { status: "done" }), "t-4", { deleted: true });
    expect(usedTags(file)).toEqual([
      { tag: "book", open: 2 },
      { tag: "2026-12", open: 2 },
      { tag: "2026-11", open: 1 },
      { tag: "舊的", open: 0 },
    ]);
  });

  test("a later month is before an earlier one, and 10 after 9", () => {
    const tags = usedTags(fileOf("甲 #2026-9 #2026-10 #2027-01")).map(({ tag }) => tag);
    expect(tags).toEqual(["2027-01", "2026-10", "2026-9"]);
  });

  test("are found by any part, with or without #, whatever the case", () => {
    const found = (typed: string) => findTags(usedTags(some), typed).map(({ tag }) => tag);
    expect(found("OO")).toEqual(["book"]);
    expect(found("#-1")).toEqual(["2026-12", "2026-11"]);
    expect(found("沒有")).toEqual([]);
    expect(found("")).toHaveLength(5);
  });

  test("complete what is typed, until it is one of them", () => {
    const completed = (typed: string) => completionsOf(usedTags(some), typed).length;
    expect(completed("")).toBe(5);
    expect(completed("2026-1")).toBe(2);
    expect(completed("2026-12")).toBe(0);
    expect(completed("BOOK")).toBe(0);
    // `#12` may be a number: not taken for a month.
    expect(completed("2026")).toBe(2);
    expect(completed("12")).toBe(0);
  });
});

test.each([
  ["買菜 #", { from: 3, typed: "", rest: "" }],
  ["買菜 #20", { from: 3, typed: "20", rest: "" }],
  ["#重", { from: 0, typed: "重", rest: "" }],
  ["買菜 #20 ", undefined],
  ["買菜#20", undefined],
  ["買菜 #重，", undefined],
])("the tag being typed at the end of 「%s」", (title, typed) => {
  expect(typedTagAt(title, title.length)).toEqual(typed);
});

test("the tag being typed in the middle ends at the caret", () => {
  expect(typedTagAt("買菜 #2026 明天", 6)).toEqual({ from: 3, typed: "20", rest: "26" });
});

test.each([
  ["#2026-12", "2026-12"],
  ["2026-12", "2026-12"],
  [" 重要 ", "重要"],
  ["", undefined],
  ["#", undefined],
  ["593", undefined],
  ["重要 的", undefined],
  ["##重要", undefined],
])("「%s」 as a tag", (text, tag) => {
  expect(tagOf(text)).toBe(tag);
});

test("the tag a list is of is not among those beside a name", () => {
  const task = { title: "讀 #Book #重要", tags: ["Book", "重要"] };
  expect(tagsBeside(task)).toEqual(["Book", "重要"]);
  expect(tagsBeside(task, "book")).toEqual(["重要"]);
});
