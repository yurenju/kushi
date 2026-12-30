import { describe, expect, test } from "vitest";
import { textValue } from "../../core/publishing/index.ts";
import { withoutBom } from "./link-sources.ts";
import { parseNoteText } from "./note-text.ts";
import {
  mergeByProperties,
  propertiesOf,
  type PropertyValue,
  settingProperty,
  withProperties,
} from "./properties.ts";

const read = (text: string) =>
  propertiesOf(parseNoteText(text))?.map(({ name, value }) => [
    name,
    value && (value.list ? value.values.map((each) => each.text) : value.values[0]?.text),
  ]);

test("reads what is at the top of a note", () => {
  const note = `---
# 註解
title: "日漫：看不懂"
date: 2026-12-30 # 今天
空的:
tags: [漫畫, 'a, b']
aliases:
  - 一

  # 註解
  - 二
list:
- 三
nested:
  a: 1
text: |
  第一行
"a: b": c
---
內文: 不是屬性`;
  expect(read(note)).toEqual([
    ["title", "日漫：看不懂"],
    ["date", "2026-12-30"],
    ["空的", undefined],
    ["tags", ["漫畫", "a, b"]],
    ["aliases", ["一", "二"]],
    ["list", ["三"]],
    ["nested", undefined],
    ["text", undefined],
    ["a: b", "c"],
  ]);
});

test("a note without them has none, and one with something else there is not read", () => {
  expect(read("# 標題")).toEqual([]);
  expect(read("---\n沒有關起來")).toEqual([]);
  expect(read("---\n- 清單\n---\n")).toBeUndefined();
  expect(read("---\na: 1\na: 2\n---\n")).toBeUndefined();
});

test.each([
  ["[Murphy's law, b]", ["Murphy's law", "b"]],
  ['[\'a, b\', "c\\"]", d # e]', undefined],
  ['[\'a, b\', "c\\"]", d,] # e [f]', ["a, b", 'c"]', "d"]],
  ["[]", []],
  ["[a, , b]", undefined],
  ["['a' b]", undefined],
  ["[a #b, c]", undefined],
  ["[a: b]", undefined],
  ["[[a], b]", undefined],
  ["[a, b", undefined],
  ["[a] b", undefined],
])("reads the list %s whole, or not at all", (yaml, values) => {
  expect(read(`---\ntags: ${yaml}\n---\n`)).toEqual([["tags", values]]);
});

test("a list with another in it is not read", () => {
  expect(read("---\ntags:\n  - a\n    - b\n---\n")).toEqual([["tags", undefined]]);
});

const one = (text: string): PropertyValue => ({ values: [textValue(text)], list: false });
const set = (text: string, name: string, value: PropertyValue) =>
  withProperties(text, [settingProperty(parseNoteText(withoutBom(text)), name, value)]);

describe("setting a property", () => {
  const NOTE = "\uFEFF---\r\ntags:   [a]   # 留著\r\ntitle: 舊的\r\n  \r\n---\r\n\r\n內文  \r\n";

  test("changes its lines alone", () => {
    expect(set(NOTE, "title", one("新的"))).toBe(NOTE.replace("舊的", "新的"));
    const list = { values: [textValue("a"), textValue("b")], list: true };
    expect(set("---\na: 1\nb: 2\n---\n", "a", list)).toBe("---\na:\n  - a\n  - b\nb: 2\n---\n");
  });

  test("adds one after the others, or makes them", () => {
    expect(set(NOTE, "published", one("x"))).toBe(
      NOTE.replace("  \r\n---", "  \r\npublished: x\r\n---"),
    );
    expect(set("# 標題\n內文", "published", one("x"))).toBe(
      "---\npublished: x\n---\n\n# 標題\n內文",
    );
    expect(set("", "published", one("x"))).toBe("---\npublished: x\n---\n");
  });

  test("keeps what was written in it since", () => {
    const change = settingProperty(parseNoteText("---\ntitle: 舊的\n---\n"), "title", one("新的"));
    const since = "---\ntitle: 別人改的\n---\n內文也改了";
    expect(withProperties(since, [change])).toBe(since);
  });
});

describe("merging a note one side only set properties of", () => {
  const BASE = "---\ntitle: 標題\n---\n第一段\n第二段";
  const PUBLISHED =
    "---\ntitle: 標題\ndate: 2026-12-30\npublished_to: posts/a.md\n---\n第一段\n第二段";

  test("keeps what the other wrote", () => {
    const typed = BASE.replace("第二段", "第二段，還在打");
    const both = PUBLISHED.replace("第二段", "第二段，還在打");
    expect(mergeByProperties(PUBLISHED, typed, BASE)).toBe(both);
    expect(mergeByProperties(typed, PUBLISHED, BASE)).toBe(both);
  });

  test("also where the note had none", () => {
    const published = "---\npublished_to: x\n---\n\n內文";
    expect(mergeByProperties(published, "內文，還在打", "內文")).toBe(
      "---\npublished_to: x\n---\n\n內文，還在打",
    );
  });

  test("also what it wrote in another property", () => {
    const typed = BASE.replace("標題", "新標題");
    expect(mergeByProperties(PUBLISHED, typed, BASE)).toBe(PUBLISHED.replace("標題", "新標題"));
  });

  test("not where neither is published: other notes are merged as they were before", () => {
    const tagged = BASE.replace("---\n第", "tags: 貓\n---\n第");
    expect(mergeByProperties(tagged, BASE.replace("第二段", "也改過"), BASE)).toBeUndefined();
  });

  test("not when both wrote below them, or in the same one", () => {
    const outside = PUBLISHED.replace("第一段", "改過");
    expect(mergeByProperties(outside, BASE.replace("第二段", "也改過"), BASE)).toBeUndefined();
    const dated = BASE.replace("---\n第一段", "date: 明天\n---\n第一段，改過");
    expect(mergeByProperties(PUBLISHED, dated, BASE)).toBeUndefined();
  });
});
