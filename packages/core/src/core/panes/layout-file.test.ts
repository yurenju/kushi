import { describe, expect, test } from "vitest";
import { onePane, parseLayout, split, writeLayout } from "./index.ts";

const TODAY = "2026-12-23";

const pane = (id: number, items: unknown = [{ kind: "tasks" }]) => ({
  kind: "pane",
  id,
  items,
  shown: 0,
});
const row = (...nodes: readonly unknown[]) => ({
  kind: "split",
  id: 9,
  direction: "row",
  parts: nodes.map((node) => ({ node, share: 1 / nodes.length })),
});
const stored = (root: unknown, used: readonly unknown[], more: object = {}) =>
  JSON.stringify({ version: 1, root, used, next: 10, ...more });

test("a layout is read as it was written, with what its things are shown with", () => {
  const two = split(
    onePane({ kind: "file", path: "日記/2026-12-10.md" }),
    1,
    { kind: "tasks", params: { query: "week" } },
    "row",
  );
  const three = split(two, 1, { kind: "day", day: "2026-12-11" }, "column");
  const four = split(three, 1, { kind: "week", day: "2026-12-11" }, "column");
  const layout = split(
    four,
    1,
    { kind: "month", month: "2026-12", params: { day: "2026-12-25" } },
    "row",
  );
  expect(parseLayout(writeLayout(layout), TODAY)).toEqual({ _tag: "Ok", value: layout });
});

test("several things in a pane, one of them shown, are read too", () => {
  const items = [
    { kind: "settings" },
    { kind: "activity" },
    { kind: "trash", params: { file: "7" } },
    { kind: "history", path: "日記/散步.md", params: { version: "7" } },
  ];
  const read = parseLayout(stored({ ...pane(1, items), shown: 1 }, [1]), TODAY);
  expect(read).toMatchObject({ _tag: "Ok", value: { root: { items, shown: 1 } } });
});

test("shares that do not quite add up are made to", () => {
  const root = {
    ...row(),
    parts: [
      { node: pane(1), share: 1 },
      { node: pane(2), share: 3 },
    ],
  };
  expect(parseLayout(stored(root, [2, 1]), TODAY)).toMatchObject({
    _tag: "Ok",
    value: { root: { parts: [{ share: 0.25 }, { share: 0.75 }] } },
  });
});

test("the task page that showed 一週 is the week of today now, and the rest as it was", () => {
  const items = [
    { kind: "tasks", params: { view: "week", tag: "旅行" } },
    { kind: "tasks", params: { view: "list", tag: "旅行" } },
    { kind: "tasks", params: { view: "list" } },
    { kind: "file", path: "甲.md", params: { view: "week" } },
  ];
  expect(parseLayout(stored(pane(1, items), [1]), TODAY)).toMatchObject({
    _tag: "Ok",
    value: {
      root: {
        items: [
          { kind: "week", day: TODAY },
          { kind: "tasks", params: { tag: "旅行" } },
          { kind: "tasks" },
          { kind: "file", path: "甲.md", params: { view: "week" } },
        ],
      },
    },
  });
});

describe("what cannot be understood is told, not guessed at", () => {
  test.each([
    ["no JSON", "{"],
    ["no object", "[]"],
    ["a later version", stored(pane(1), [1], { version: 2 })],
    ["no panes", stored(undefined, [])],
    ["a pane with nothing in it", stored(pane(1, []), [1])],
    ["a pane showing what is not there", stored({ ...pane(1), shown: 1 }, [1])],
    ["a kind of thing not known", stored(pane(1, [{ kind: "query" }]), [1])],
    ["a file without a path", stored(pane(1, [{ kind: "file" }]), [1])],
    ["a week of no day", stored(pane(1, [{ kind: "week" }]), [1])],
    ["a month that is none", stored(pane(1, [{ kind: "month", month: 12 }]), [1])],
    ["params that are no texts", stored(pane(1, [{ kind: "tasks", params: { a: 1 } }]), [1])],
    ["a split of one", stored(row(pane(1)), [1])],
    ["a split no way known", stored({ ...row(pane(1), pane(2)), direction: "up" }, [1, 2])],
    [
      "a share of nothing",
      stored(
        {
          ...row(),
          parts: [
            { node: pane(1), share: 0 },
            { node: pane(2), share: 1 },
          ],
        },
        [1, 2],
      ),
    ],
    ["two of the same number", stored(row(pane(1), pane(1)), [1])],
    ["one never used", stored(row(pane(1), pane(2)), [1])],
    ["one used that is not there", stored(pane(1), [1, 2])],
  ])("%s", (_, text) => {
    expect(parseLayout(text, TODAY)).toMatchObject({
      _tag: "Err",
      error: { _tag: "UnreadableLayout" },
    });
  });
});
