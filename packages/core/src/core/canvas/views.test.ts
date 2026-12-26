import { expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasState,
  documentText,
  newTextCard,
  openCanvas,
  openDocument,
  stepCanvas,
} from "./index.ts";

const FILE = `{"nodes":[
{"id":"a","type":"text","text":"甲","x":0,"y":0,"width":100,"height":100},
{"id":"b","type":"text","text":"乙","x":200,"y":0,"width":100,"height":100}
]}`;

const opened = openDocument(FILE);
const document = opened._tag === "Ok" ? opened.value : panic("no canvas");

const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);
const viewAt = (zoom: number) =>
  run(openCanvas(document.canvas, { width: 800, height: 600 }, { x: 0, y: 0, zoom }, document), {
    type: "allow",
    allowed: "all",
  });
/** `state` told of what the other view, `from`, came to. */
const told = (state: CanvasState, { canvas, editing }: CanvasState) =>
  run(state, { type: "shared", canvas, editing });
const held = { command: false, shift: false, alt: false };
const key = (name: "undo" | "remove"): CanvasEvent => ({
  type: "key",
  key: name,
  card: undefined,
  time: 0,
  held,
});
const textOf = ({ editing }: CanvasState) => editing && documentText(editing.document);

test("two views have one canvas and one list of steps, each its own place and selection", () => {
  const one = run(viewAt(1), { type: "select", ids: ["a"] }, key("remove"));
  const other = told(run(viewAt(0.5), { type: "select", ids: ["a", "b"] }), one);
  expect(other.canvas.nodes.map(({ id }) => id)).toEqual(["b"]);
  expect(other.selected).toEqual(["b"]);
  expect(other.view.zoom).toBe(0.5);
  const undone = run(other, key("undo"));
  expect(textOf(undone)).toBe(FILE);
  const back = told(one, undone);
  expect(textOf(back)).toBe(FILE);
  expect(back.selected).toEqual([]);
  expect(back.editing).toBe(undone.editing);
  expect(told(back, undone)).toBe(back);
});

test("a card written in goes on, with the text another view gave it", () => {
  const writing = run(viewAt(1), { type: "write", card: "a", time: 0 });
  const typed = run(writing, { type: "typed", text: "甲一" });
  const elsewhere = told(viewAt(1), typed);
  expect(elsewhere.writing).toBeUndefined();
  expect(textOf(elsewhere)).toContain("甲一");
  const undone = run(elsewhere, key("undo"));
  expect(told(typed, undone).writing?.text).toBe("甲");
});

test("a new card with nothing written yet is of its own view, and stays there", () => {
  const card = newTextCard("c", { x: 400, y: 300 }, document.canvas);
  const adding = run(viewAt(1), { type: "addText", card, time: 0 });
  const other = run(viewAt(1), { type: "select", ids: ["b"] }, key("remove"));
  const after = told(adding, other);
  expect(after.writing?.card.id).toBe("c");
  expect(after.canvas.nodes.map(({ id }) => id)).toEqual(["a"]);
});

test("with nothing left to edit, no more is written", () => {
  const writing = run(viewAt(1), { type: "write", card: "a", time: 0 });
  const after = run(writing, { type: "shared", canvas: document.canvas, editing: undefined });
  expect(after.writing).toBeUndefined();
  expect(after.editing).toBeUndefined();
});
