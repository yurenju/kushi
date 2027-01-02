import { describe, expect, test } from "vitest";
import {
  CANVASES_LIMIT,
  type CanvasLeft,
  inUse,
  type KeptLayout,
  keptMoved,
  keptWithout,
  onePane,
  type PaneItem,
  type PaneLayout,
  panesOf,
  panesToStart,
  parseKeptLayout,
  shownIn,
  split,
  withCanvasLeft,
  writeKeptLayout,
} from "./index.ts";

const file = (path: string): PaneItem => ({ kind: "file", path });
const TODAY = "2026-12-23";
const START: PaneItem = { kind: "start" };

/** 甲 on the left, 板 on the right, in use. */
const TWO = split(onePane(file("甲.md")), 1, file("板.canvas"), "row");
const OTHER = split(onePane(file("丙.md")), 1, { kind: "tasks" }, "row");
const RIGHT = inUse(TWO).id;

const kept = (layout: PaneLayout, more: Partial<KeptLayout> = {}): KeptLayout => ({
  id: "i1",
  layout,
  canvases: [],
  by: "w1",
  at: 5,
  ...more,
});
const left = (pane: number, path: string, x = 0): CanvasLeft => ({
  pane,
  path,
  view: { x, y: 0, zoom: 1 },
});

/** What the panes show, from the left, the one in use in 「」. */
const shown = (layout: PaneLayout) =>
  panesOf(layout).map((pane) => {
    const item = shownIn(pane);
    const name = item.kind === "file" ? item.path : item.kind;
    return pane === inUse(layout) ? `「${name}」` : name;
  });

describe("what is kept, as text", () => {
  test("is read as it was written, but for the canvases of panes that are gone", () => {
    const it = kept(TWO, { entry: "k1", canvases: [left(RIGHT, "板.canvas", 40)] });
    expect(parseKeptLayout(writeKeptLayout(it), TODAY)).toEqual(it);
    const more = { ...it, canvases: [...it.canvases, left(99, "板.canvas")] };
    expect(parseKeptLayout(writeKeptLayout(more), TODAY)).toEqual(it);
  });

  test.each([
    ["no JSON", "{"],
    ["no object", "[]"],
    ["a later version", JSON.stringify({ version: 2 })],
    ["a layout not understood", writeKeptLayout(kept(TWO)).replace("甲.md", '甲"')],
    ["no window", writeKeptLayout(kept(TWO)).replace('"by":"w1"', '"by":1')],
  ])("%s is nothing", (_, text) => {
    expect(parseKeptLayout(text, TODAY)).toBeUndefined();
  });

  test("a place that is none is left out", () => {
    const none = { x: 1, y: 2, zoom: 0 };
    const text = writeKeptLayout(kept(TWO, { canvases: [{ ...left(RIGHT, "a"), view: none }] }));
    expect(parseKeptLayout(text, TODAY)?.canvases).toEqual([]);
    expect(parseKeptLayout(text.replace(/"canvases":\[.*?\]/u, '"canvases":[7]'), TODAY)).toEqual(
      kept(TWO),
    );
  });
});

test("a canvas has one place in a pane, and there is an end to how many are kept", () => {
  const twice = [left(1, "a", 1), left(2, "a", 2), left(1, "b", 3), left(1, "a", 4)];
  expect(twice.reduce(withCanvasLeft, [])).toEqual([
    left(1, "a", 4),
    left(1, "b", 3),
    left(2, "a", 2),
  ]);
  const many = Array.from({ length: CANVASES_LIMIT + 1 }, (_, at) => left(1, `${at}`));
  expect(many.reduce(withCanvasLeft, [])).toHaveLength(CANVASES_LIMIT);
});

test("files moved are where they are now, and one deleted leaves nothing chosen", () => {
  const it = kept(TWO, { canvases: [left(RIGHT, "板.canvas")] });
  const moved = keptMoved(it, (path) => (path === "板.canvas" ? "圖/板.canvas" : path));
  expect(shown(moved.layout)).toEqual(["甲.md", "「圖/板.canvas」"]);
  expect(moved.canvases).toEqual([left(RIGHT, "圖/板.canvas")]);
  const gone = keptWithout(it, "板.canvas");
  expect(shown(gone.layout)).toEqual(["甲.md", "「start」"]);
  expect(gone.canvases).toEqual([]);
});

test("the change history of a note deleted leaves nothing chosen either", () => {
  const it = kept(onePane({ kind: "history", path: "甲.md" }));
  expect(shownIn(inUse(keptWithout(it, "甲.md").layout))).toEqual(START);
});

describe("the panes a page begins with", () => {
  const start = (more: Partial<Parameters<typeof panesToStart>[0]>) => {
    const { layout, from } = panesToStart({
      address: START,
      pane: undefined,
      isOwn: false,
      phone: false,
      window: undefined,
      device: undefined,
      ...more,
    });
    return { shown: shown(layout), by: from?.by };
  };
  const window = kept(TWO, { by: "window" });
  const device = kept(OTHER, { by: "device" });

  test("at / are the window's own, or else the last there were", () => {
    expect(start({ window, device })).toEqual({ shown: ["甲.md", "「板.canvas」"], by: "window" });
    expect(start({ device })).toEqual({ shown: ["丙.md", "「tasks」"], by: "device" });
    expect(start({})).toEqual({ shown: ["「start」"], by: undefined });
  });

  test("at / on a phone are the list page", () => {
    expect(start({ window, device, phone: true })).toEqual({ shown: ["「start」"], by: undefined });
  });

  test("at an address opened by itself are what it names alone", () => {
    const address = file("丁.md");
    expect(start({ address, window, device })).toEqual({ shown: ["「丁.md」"], by: undefined });
  });

  test("loaded again are the window's own, with what the address names in its pane", () => {
    const at = { window, device, isOwn: true };
    const same = start({ ...at, address: file("板.canvas"), pane: RIGHT });
    expect(same).toEqual({ shown: ["甲.md", "「板.canvas」"], by: "window" });
    const inLeft = start({ ...at, address: file("丁.md"), pane: 1 });
    expect(inLeft).toEqual({ shown: ["「丁.md」", "板.canvas"], by: "window" });
    const inNone = start({ ...at, address: file("丁.md"), pane: 77 });
    expect(inNone.shown).toEqual(["甲.md", "「丁.md」"]);
  });

  test("loaded again with nothing kept are what the address names", () => {
    const address = file("丁.md");
    expect(start({ address, isOwn: true, pane: 3, device }).shown).toEqual(["「丁.md」"]);
  });
});
