import { describe, expect, test } from "vitest";
import { notePath } from "../vault/vault-contract.ts";
import {
  foldedIn,
  type FoldTitle,
  keptFolds,
  parseNoteFolds,
  parseTaskFolds,
  sameFolds,
} from "./index.ts";

const heading = (line: number, text: string): FoldTitle => ({ kind: "heading", line, text });
const item = (line: number, text: string): FoldTitle => ({ kind: "item", line, text });

describe("what was folded, in the text as it is now", () => {
  test("is what it was in the text it was kept of", () => {
    const all = [heading(0, "旅行"), heading(2, "行李"), item(3, "衣服")];
    expect(foldedIn(keptFolds([heading(2, "行李"), item(3, "衣服")]), all)).toEqual([2, 3]);
  });

  test("goes with its text, wherever that went", () => {
    const now = [heading(4, "旅行"), heading(9, "行李")];
    expect(foldedIn(keptFolds([heading(2, "行李")]), now)).toEqual([9]);
  });

  test("whose text is not there any more is folded nowhere, not by its line either", () => {
    expect(foldedIn(keptFolds([heading(2, "行李")]), [heading(2, "交通")])).toEqual([]);
  });

  test("is the nearest of several with the same text", () => {
    const now = [heading(1, "待辦"), heading(12, "待辦"), heading(40, "待辦")];
    expect(foldedIn(keptFolds([heading(10, "待辦")]), now)).toEqual([12]);
  });

  test("two with the same text are two still, though one is nearest to both", () => {
    const kept = keptFolds([heading(3, "待辦"), heading(10, "待辦")]);
    expect(foldedIn(kept, [heading(13, "待辦"), heading(20, "待辦")])).toEqual([13, 20]);
    expect(foldedIn(kept, [heading(10, "待辦"), heading(17, "待辦")])).toEqual([10, 17]);
    expect(foldedIn(kept, [heading(13, "待辦")])).toEqual([13]);
  });

  test("a heading is not taken for an item that says the same", () => {
    expect(foldedIn(keptFolds([heading(2, "行李")]), [item(2, "行李")])).toEqual([]);
  });

  test("one without text is looked for nowhere else", () => {
    const kept = keptFolds([item(2, "")]);
    expect(foldedIn(kept, [item(2, "")])).toEqual([2]);
    expect(foldedIn(kept, [item(3, "")])).toEqual([]);
  });
});

test("what a heading says is not in what is kept", () => {
  expect(JSON.stringify(keptFolds([heading(2, "行李")]))).not.toContain("行李");
});

test("two are the same with the same ones folded at the same lines", () => {
  const kept = keptFolds([heading(2, "行李"), item(5, "衣服")]);
  expect(sameFolds(kept, keptFolds([heading(2, "行李"), item(5, "衣服")]))).toBe(true);
  expect(sameFolds(kept, keptFolds([heading(2, "行李")]))).toBe(false);
  expect(sameFolds(kept, keptFolds([heading(2, "行李"), item(6, "衣服")]))).toBe(false);
});

describe("what was folded in a vault's notes and descriptions", () => {
  const kept = keptFolds([heading(2, "行李")]);

  test("is read as it was written", () => {
    const notes = [[notePath("甲.md"), kept]];
    expect(parseNoteFolds(JSON.parse(JSON.stringify(notes)))).toEqual(notes);
    const tasks = [["t1", kept]];
    expect(parseTaskFolds(JSON.parse(JSON.stringify(tasks)))).toEqual(tasks);
  });

  test.each([
    ["nothing", undefined],
    ["no list", { "甲.md": kept }],
    ["no path", [["../甲.md", kept]]],
    ["no folds", [["甲.md", 5]]],
    ["a line that is none", [["甲.md", [[-1, "x"]]]]],
    ["another version's", [["甲.md", [{ line: 2 }]], 7, ["甲.md"]]],
  ])("%s is none", (_, stored) => {
    expect(parseNoteFolds(stored)).toEqual([]);
  });
});
