import * as fc from "fast-check";
import { expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasState,
  distance,
  documentText,
  openCanvas,
  openDocument,
  type Point,
  stepCanvas,
} from "./index.ts";
import { toScreen } from "./viewport.ts";

const point = fc.record({
  x: fc.integer({ min: 0, max: 800 }),
  y: fc.integer({ min: 0, max: 600 }),
});
const start = openCanvas({ nodes: [], edges: [] }, { width: 800, height: 600 }, undefined);
const held = { command: false, shift: false, alt: false };

test("where a drag ends depends on its press and its release, not on what is between", () => {
  fc.assert(
    fc.property(point, fc.array(point), point, (from, between, to) => {
      fc.pre(distance(from, to) > 4);
      const press: CanvasEvent = {
        type: "down",
        pointer: 1,
        touch: false,
        at: from,
        time: 0,
        held,
        scrollable: undefined,
      };
      const release: CanvasEvent = { type: "up", pointer: 1, at: to, time: 0, held };
      const moves = between.map((at): CanvasEvent => ({
        type: "move",
        pointer: 1,
        at,
        time: 0,
        held,
        pressed: true,
      }));
      const { view, gesture } = [press, ...moves, release].reduce(stepCanvas, start);
      expect(view.x).toBeCloseTo(from.x - to.x);
      expect(view.y).toBeCloseTo(from.y - to.y);
      expect(gesture.kind).toBe("idle");
    }),
  );
});

const fromOk = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");

const text = JSON.stringify({
  nodes: [
    { id: "a", type: "text", x: 100, y: 100, width: 200, height: 150, text: "甲" },
    { id: "b", type: "text", x: 400, y: 200, width: 120, height: 100, text: "乙" },
    { id: "g", type: "group", x: 80, y: 80, width: 600, height: 400 },
  ],
  edges: [
    { id: "ab", fromNode: "a", toNode: "b" },
    { id: "ga", fromNode: "g", fromSide: "bottom", toNode: "a", toSide: "bottom" },
  ],
});
const document = fromOk(openDocument(text));

/** One canvas to be edited, with these selected. */
const editing = (selected: readonly string[]) =>
  [{ type: "allow", allowed: "all" } as const, { type: "select", ids: selected } as const].reduce(
    stepCanvas,
    openCanvas(document.canvas, { width: 800, height: 600 }, { x: 0, y: 0, zoom: 1 }, document),
  );

const pressAt = (at: Point, shift: boolean): CanvasEvent => ({
  newEdge: "new",
  type: "down",
  pointer: 1,
  touch: false,
  at,
  time: 0,
  held: { ...held, shift },
  scrollable: undefined,
});
const moveTo = (at: Point): CanvasEvent => ({
  type: "move",
  pointer: 1,
  at,
  time: 0,
  held,
  pressed: true,
});
const releaseAt = (at: Point): CanvasEvent => ({ type: "up", pointer: 1, at, time: 0, held });
const wheelAt = (at: Point, dy: number, command: boolean): CanvasEvent => ({
  type: "wheel",
  at,
  dx: 0,
  dy,
  unit: "pixel",
  time: 0,
  held: { ...held, command },
  scrollable: undefined,
});

/**
 * Where each kind of drag that does something begins: on a card, one of two,
 * a border, empty canvas with Shift, a dot of a card and of a group, either
 * end of an edge, the border of a group, a card selected with one, and the
 * inside of a group.
 */
const press = fc.constantFrom(
  { selected: [], at: { x: 200, y: 180 }, shift: false },
  { selected: ["a", "b"], at: { x: 450, y: 250 }, shift: false },
  { selected: ["b"], at: { x: 200, y: 180 }, shift: true },
  { selected: ["a"], at: { x: 300, y: 250 }, shift: false },
  { selected: ["a"], at: { x: 100, y: 170 }, shift: false },
  { selected: ["b"], at: { x: 350, y: 350 }, shift: true },
  { selected: ["a"], at: { x: 315, y: 175 }, shift: false },
  { selected: ["g"], at: { x: 65, y: 280 }, shift: false },
  { selected: ["ab"], at: { x: 300, y: 175 }, shift: false },
  { selected: ["ab"], at: { x: 400, y: 250 }, shift: false },
  { selected: ["a"], at: { x: 500, y: 80 }, shift: false },
  { selected: ["g", "b"], at: { x: 450, y: 250 }, shift: false },
  { selected: ["g"], at: { x: 350, y: 400 }, shift: false },
);

test("each of those presses comes to the drag it is there for", () => {
  const kinds = [
    [["a"], { x: 315, y: 175 }, "connecting"],
    [["g"], { x: 65, y: 280 }, "connecting"],
    [["ab"], { x: 300, y: 175 }, "reconnecting"],
    [["ab"], { x: 400, y: 250 }, "reconnecting"],
    [["a"], { x: 500, y: 80 }, "moving"],
    [["g", "b"], { x: 450, y: 250 }, "moving"],
    [["g"], { x: 350, y: 400 }, "moving"],
  ] as const;
  for (const [selected, at, kind] of kinds) {
    const dragged = [pressAt(at, false), moveTo({ x: 700, y: 30 })].reduce(
      stepCanvas,
      editing(selected),
    );
    expect(dragged.gesture.kind).toBe(kind);
  }
});
const between = fc.oneof(
  { weight: 3, arbitrary: point.map(moveTo) },
  fc.tuple(point, fc.integer({ min: -90, max: 90 }), fc.boolean()).map((args) => wheelAt(...args)),
);
const textOf = (state: CanvasState) =>
  state.editing === undefined ? undefined : documentText(state.editing.document);

test("what a drag does depends on its press and its release alone", () => {
  fc.assert(
    fc.property(press, fc.array(point), point, (from, wandering, to) => {
      const before = editing(from.selected);
      const down = pressAt(from.at, from.shift);
      const direct = [down, releaseAt(to)].reduce(stepCanvas, before);
      const wandered = [down, ...wandering.map(moveTo), releaseAt(to)].reduce(stepCanvas, before);
      expect(textOf(wandered)).toBe(textOf(direct));
      expect(wandered.selected).toEqual(direct.selected);
      expect(wandered.view).toEqual(direct.view);
      expect(wandered.click).toEqual(direct.click);
    }),
  );
});

test("let go near the press it is a click and changes nothing, however it went", () => {
  const near = fc
    .tuple(fc.integer({ min: -4, max: 4 }), fc.integer({ min: -4, max: 4 }))
    .filter(([x, y]) => Math.hypot(x, y) <= 4);
  fc.assert(
    fc.property(press, fc.array(point), near, (from, wandering, [dx, dy]) => {
      const done = [
        pressAt(from.at, from.shift),
        ...wandering.map(moveTo),
        releaseAt({ x: from.at.x + dx, y: from.at.y + dy }),
      ].reduce(stepCanvas, editing(from.selected));
      expect(done.canvas).toBe(document.canvas);
      expect(done.editing?.undos).toEqual([]);
    }),
  );
});

test("let go where the canvas under the pointer is the point pressed, nothing is changed", () => {
  fc.assert(
    fc.property(press, fc.array(between), (from, events) => {
      const dragged = [pressAt(from.at, from.shift), ...events].reduce(
        stepCanvas,
        editing(from.selected),
      );
      const back = toScreen(dragged.view, from.at);
      expect(stepCanvas(dragged, releaseAt(back)).canvas).toBe(document.canvas);
    }),
  );
});

test("called off at any time, the canvas and what was selected are what they were", () => {
  const off = fc.constantFrom<CanvasEvent>(
    { type: "cancel" },
    { type: "cancel", pointer: 1 },
    { type: "key", key: "escape", card: undefined, time: 0, held },
    releaseAt({ x: 900, y: 100 }),
  );
  fc.assert(
    fc.property(press, fc.array(between), off, (from, events, end) => {
      // Past the click distance, so that it is a drag that is called off.
      const all = [pressAt(from.at, from.shift), ...events, moveTo({ x: 799, y: 1 }), end];
      const done = all.reduce(stepCanvas, editing(from.selected));
      expect(done.canvas).toBe(document.canvas);
      expect(done.shown).toBe(document.canvas);
      expect(done.selected).toEqual(from.selected);
      expect(done.gesture.kind).toBe("idle");
    }),
  );
});

test("undone, a drag leaves the file as it was, to the byte", () => {
  fc.assert(
    fc.property(press, fc.array(between), point, (from, events, to) => {
      const done = [pressAt(from.at, from.shift), ...events, releaseAt(to)].reduce(
        stepCanvas,
        editing(from.selected),
      );
      expect(done.editing?.undos.length).toBeLessThanOrEqual(1);
      const undone = stepCanvas(done, { type: "key", key: "undo", card: undefined, time: 0, held });
      expect(textOf(undone)).toBe(text);
    }),
  );
});
