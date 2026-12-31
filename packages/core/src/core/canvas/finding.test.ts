import { describe, expect, test } from "vitest";
import { type Canvas, createCanvasSearch, parseCanvas } from "./index.ts";

const at = (id: string, x: number, y: number, more: object) => ({
  id,
  x,
  y,
  width: 100,
  height: 100,
  ...more,
});
const file = (id: string, x: number, y: number, path: string, subpath?: string) =>
  at(id, x, y, { type: "file", file: path, ...(subpath === undefined ? {} : { subpath }) });
const group = (id: string, x: number, label: string) =>
  at(id, x, 0, { type: "group", label, width: 1000, height: 1000 });

const canvasOf = (...nodes: readonly object[]): Canvas => {
  const parsed = parseCanvas(JSON.stringify({ nodes }));
  return parsed._tag === "Ok" ? parsed.value : { nodes: [], edges: [] };
};
const rows = (canvas: Canvas, query: string) =>
  createCanvasSearch(canvas)
    .search(query)
    .found.map(({ item }) => [
      item.id,
      item.name + item.section,
      [item.folder, item.group, item.nth].filter((each) => each !== undefined).join(" · "),
    ]);
const ids = (canvas: Canvas, query: string) => rows(canvas, query).map(([id]) => id);

describe("finding something on a canvas", () => {
  const board = canvasOf(
    group("trip", 0, "旅行 2026"),
    file("note", 10, 10, "日記/旅行的早餐.md"),
    file("picture", 200, 10, "附件/旅行.PNG"),
    file("other", 400, 10, "旅行/行李.md"),
    at("text", 600, 10, { type: "text", text: "旅行" }),
    at("link", 800, 10, { type: "link", url: "https://example.com/旅行" }),
    group("nameless", 3000, ""),
  );

  test("goes by the names of notes, files and groups: not folders, texts or addresses", () => {
    expect(ids(board, "旅行")).toEqual(["note", "picture", "trip"]);
    expect(ids(board, "行李")).toEqual(["other"]);
    expect(ids(board, "日記")).toEqual([]);
    expect(ids(board, "example")).toEqual([]);
  });

  test("a note with a title is found by that and by its file name, which it says", () => {
    const search = createCanvasSearch(board, (path) =>
      path === "旅行/行李.md" ? "帶什麼去" : undefined,
    );
    const found = (query: string) =>
      search
        .search(query)
        .found.map(({ item, matches, placeMatches }) => [
          item.name,
          item.fileName,
          matches.length,
          placeMatches.length,
        ]);
    expect(found("什麼")).toEqual([["帶什麼去", "行李", 1, 0]]);
    expect(found("行李")).toEqual([["帶什麼去", "行李", 0, 1]]);
  });

  test("a note is found without its .md, another file with its extension", () => {
    expect(ids(board, "md")).toEqual([]);
    expect(ids(board, "png")).toEqual(["picture"]);
  });

  test("each word typed is somewhere in the name, whatever the width or case", () => {
    expect(ids(board, "早餐 旅行")).toEqual(["note"]);
    expect(ids(board, "ＰＮＧ")).toEqual(["picture"]);
    expect(ids(board, "旅行2026")).toEqual(["trip"]);
  });

  test("nothing typed finds nothing", () => {
    expect(createCanvasSearch(board).search("  ")).toEqual({ found: [], total: 0 });
  });

  test("says which group a card lies in", () => {
    expect(rows(board, "旅行")).toEqual([
      ["note", "旅行的早餐", "旅行 2026"],
      ["picture", "旅行.PNG", "旅行 2026"],
      ["trip", "旅行 2026", ""],
    ]);
  });
});

describe("cards of the same name", () => {
  test("two of one note are both found, told apart by group and section", () => {
    const canvas = canvasOf(
      group("first", 0, "一區"),
      group("second", 2000, "二區"),
      file("a", 10, 10, "甲.md"),
      file("b", 2010, 10, "甲.md"),
      file("c", 2010, 500, "甲.md", "#開頭#細節"),
      file("d", 9000, 0, "甲.md"),
    );
    expect(rows(canvas, "甲")).toEqual([
      ["d", "甲", ""],
      ["a", "甲", "一區"],
      ["b", "甲", "二區"],
      ["c", "甲 › 開頭 › 細節", "二區"],
    ]);
  });

  test("of notes in different folders say the folder", () => {
    const canvas = canvasOf(
      group("first", 0, "一區"),
      file("a", 10, 10, "日記/2026/甲.md"),
      file("b", 2010, 10, "甲.md"),
      file("c", 3010, 10, "乙甲.md"),
      file("d", 4010, 10, "圖/甲.png"),
    );
    expect(rows(canvas, "甲")).toEqual([
      ["b", "甲", "/"],
      ["a", "甲", "日記/2026 · 一區"],
      ["d", "甲.png", ""],
      ["c", "乙甲", ""],
    ]);
  });

  test("with nothing else to tell them apart are numbered from the top", () => {
    const canvas = canvasOf(
      file("low", 0, 900, "甲.md"),
      file("right", 500, 0, "甲.md"),
      file("left", 0, 0, "甲.md"),
      group("g", 5000, "甲"),
      group("h", 7000, "甲"),
    );
    expect(rows(canvas, "甲").map(([id, , detail]) => [id, detail])).toEqual([
      ["left", "1"],
      ["right", "2"],
      ["low", "3"],
      ["g", "1"],
      ["h", "2"],
    ]);
  });
});

test("of very many, the best are found and all are counted", () => {
  const canvas = canvasOf(
    ...Array.from({ length: 100 }, (_, index) =>
      file(`n${index}`, index * 200, 0, `第${index}張.md`),
    ),
  );
  const { found, total } = createCanvasSearch(canvas).search("張");
  expect(total).toBe(100);
  expect(found.map(({ item }) => item.name).slice(0, 11)).toEqual([
    ...Array.from({ length: 10 }, (_, index) => `第${index}張`),
    "第10張",
  ]);
  expect(found).toHaveLength(30);
  expect(found[0]?.matches).toEqual([{ from: 2, to: 3 }]);
});
