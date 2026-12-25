import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasState,
  documentText,
  openCanvas,
  openDocument,
  type Point,
  type Rect,
  stepCanvas,
} from "./index.ts";

const fromOk = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");

const text = JSON.stringify({
  nodes: [
    { id: "group", type: "group", x: 0, y: 0, width: 600, height: 400, label: "一區" },
    { id: "a", type: "text", x: 100, y: 100, width: 100, height: 100, text: "甲" },
    { id: "b", type: "text", x: 300, y: 100, width: 100, height: 100, text: "乙" },
    { id: "note", type: "file", x: 100, y: 450, width: 200, height: 100, file: "札記/茶.md" },
  ],
  edges: [
    { id: "ab", fromNode: "a", fromSide: "right", toNode: "b", toSide: "left" },
    { id: "bn", fromNode: "b", toNode: "note" },
  ],
});
const document = fromOk(openDocument(text));
const size = { width: 800, height: 600 };

const none = { command: false, shift: false, alt: false };
const shift = { ...none, shift: true };
const down = (at: Point, held = none, touch = false): CanvasEvent => ({
  type: "down",
  pointer: 1,
  touch,
  at,
  time: 0,
  held,
  scrollable: undefined,
});
const move = (at: Point): CanvasEvent => ({
  type: "move",
  pointer: 1,
  at,
  time: 0,
  held: none,
  pressed: true,
});
const up = (at: Point, time = 0): CanvasEvent => ({
  type: "up",
  pointer: 1,
  at,
  time,
  held: none,
});
const key = (name: Extract<CanvasEvent, { type: "key" }>["key"], time = 0, held = none) =>
  ({ type: "key", key: name, card: undefined, time, held }) satisfies CanvasEvent;
const wheel = (dx: number, dy: number, at: Point, command = false): CanvasEvent => ({
  type: "wheel",
  at,
  dx,
  dy,
  unit: "pixel",
  time: 0,
  held: { ...none, command },
  scrollable: undefined,
});
const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);

/** Shown at its own size, so that screen points are canvas points, and to be edited. */
const start = run(openCanvas(document.canvas, size, { x: 0, y: 0, zoom: 1 }, document), {
  type: "allow",
  allowed: "all",
});

const textOf = ({ editing }: CanvasState) =>
  editing === undefined ? undefined : documentText(editing.document);
const rectOf = (state: CanvasState, id: string): Rect | undefined =>
  state.canvas.nodes.find((node) => node.id === id)?.rect;
const steps = ({ editing }: CanvasState) => editing?.undos.length;

const onA = { x: 150, y: 150 };
const onB = { x: 350, y: 150 };
const empty = { x: 500, y: 300 };

describe("selecting", () => {
  test("Shift and a click adds a card, or takes it out again", () => {
    const both = run(start, down(onA), up(onA), down(onB, shift), up(onB));
    expect(both.selected).toEqual(["a", "b"]);
    expect(run(both, down(onA, shift), up(onA)).selected).toEqual(["b"]);
    const nowhere = { x: 650, y: 300 };
    expect(run(both, down(nowhere, shift), up(nowhere)).selected).toEqual(["a", "b"]);
  });

  test("Shift and a drag over empty canvas adds the cards it touches, and the groups all in it", () => {
    const a = run(start, down(onA), up(onA));
    const dragging = run(a, down({ x: 250, y: 50 }, shift), move({ x: 320, y: 120 }));
    expect(dragging.gesture.kind).toBe("selecting");
    expect(dragging.preview?.area).toEqual({ x: 250, y: 50, width: 70, height: 70 });
    expect(dragging.selected).toEqual(["a", "b"]);
    const done = run(dragging, up({ x: 320, y: 120 }));
    expect(done.selected).toEqual(["a", "b"]);
    expect(done.gesture.kind).toBe("idle");
    expect(steps(done)).toBe(0);
    expect(done.view).toBe(start.view);

    const all = run(
      start,
      wheel(-50, -50, empty),
      down({ x: 10, y: 10 }, shift),
      up({ x: 780, y: 590 }),
    );
    expect(all.selected).toEqual(["group", "a", "b", "note"]);
  });

  test("Shift and a drag keeps an edge that was selected", () => {
    const edge = run(start, { type: "select", ids: ["ab", "note"] });
    const done = run(edge, down({ x: 250, y: 50 }, shift), up({ x: 320, y: 120 }));
    expect(done.selected).toEqual(["b", "note", "ab"]);
  });

  test("called off, what was selected before is again", () => {
    const a = run(start, down(onA), up(onA));
    const dragging = run(a, down(empty, shift), move({ x: 320, y: 120 }));
    expect(run(dragging, key("escape")).selected).toEqual(["a"]);
  });

  test("the keys add the card or the group with the focus, or take it out again", () => {
    const toggle = (node: string) => ({ ...key("toggle"), card: node });
    const both = run(start, { ...key("select"), card: "a" }, toggle("b"), toggle("group"));
    expect(both.selected).toEqual(["a", "b", "group"]);
    expect(run(both, toggle("a")).selected).toEqual(["b", "group"]);
    expect(run(both, key("toggle")).selected).toEqual(["a", "b", "group"]);
    expect(steps(both)).toBe(0);
  });

  test("everything can be selected at once", () => {
    expect(run(start, key("selectAll")).selected).toEqual(["group", "a", "b", "note"]);
  });
});

describe("moving cards", () => {
  test("a card is moved by dragging it, shown on the way and changed once let go", () => {
    const dragging = run(start, down(onA), move({ x: 170, y: 160 }));
    expect(dragging.gesture.kind).toBe("moving");
    expect(dragging.preview).toEqual({
      ids: ["a"],
      rects: [{ id: "a", rect: { x: 120, y: 110, width: 100, height: 100 } }],
      area: undefined,
      target: undefined,
      accepted: true,
    });
    expect(dragging.canvas).toBe(start.canvas);
    expect(textOf(dragging)).toBe(text);
    expect(dragging.shown.nodes[2]).toBe(start.canvas.nodes[2]);

    const done = run(dragging, up({ x: 180, y: 140 }));
    expect(rectOf(done, "a")).toEqual({ x: 130, y: 90, width: 100, height: 100 });
    expect(done.selected).toEqual(["a"]);
    expect(done.preview).toBeUndefined();
    expect(done.shown).toBe(done.canvas);
    expect(done.view).toBe(start.view);
  });

  test("a card in the selection takes all of it along, as one step", () => {
    const both = run(start, down(onA), up(onA), down(onB, shift), up(onB));
    const done = run(both, down(onB), up({ x: 360, y: 200 }));
    expect(rectOf(done, "a")).toEqual({ x: 110, y: 150, width: 100, height: 100 });
    expect(rectOf(done, "b")).toEqual({ x: 310, y: 150, width: 100, height: 100 });
    expect(done.selected).toEqual(["a", "b"]);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test("a card outside the selection is moved alone, or with it when Shift is held", () => {
    const a = run(start, down(onA), up(onA));
    expect(run(a, down(onB), up({ x: 360, y: 200 })).selected).toEqual(["b"]);
    const joined = run(a, down(onB, shift), up({ x: 360, y: 200 }));
    expect(joined.selected).toEqual(["a", "b"]);
    expect(rectOf(joined, "a")).toEqual({ x: 110, y: 150, width: 100, height: 100 });
  });

  test("it goes where the pointer does at any zoom, to whole pixels", () => {
    const half = run(openCanvas(document.canvas, size, { x: 0, y: 0, zoom: 0.7 }, document), {
      type: "allow",
      allowed: "all",
    });
    const done = run(half, down({ x: 105, y: 105 }), up({ x: 115, y: 105 }));
    expect(rectOf(done, "a")).toEqual({ x: 114, y: 100, width: 100, height: 100 });
  });

  test("let go within 4 pixels of the press it is a click, wherever it went between", () => {
    const wandered = run(start, down(onA), move({ x: 300, y: 300 }), up({ x: 154, y: 150 }, 10));
    expect(wandered.canvas).toBe(start.canvas);
    expect(wandered.selected).toEqual(["a"]);
    expect(wandered.click).toEqual({ card: "a", at: { x: 154, y: 150 }, time: 10 });
    expect(rectOf(run(start, down(onA), up({ x: 155, y: 150 })), "a")?.x).toBe(105);
  });

  test("the canvas moved by the wheel meanwhile, the card stays under the pointer", () => {
    const scrolled = run(start, down(onA), move({ x: 170, y: 150 }), wheel(0, 100, onA));
    expect(scrolled.preview?.rects[0]?.rect).toEqual({ x: 120, y: 200, width: 100, height: 100 });
    const done = run(scrolled, up({ x: 170, y: 150 }));
    expect(rectOf(done, "a")).toEqual({ x: 120, y: 200, width: 100, height: 100 });
    expect(done.view).toEqual({ x: 0, y: 100, zoom: 1 });
  });

  test("the canvas moved far under a pointer that rests on a card moves the card", () => {
    const done = run(start, down(onA), wheel(0, 100, onA), up(onA));
    expect(rectOf(done, "a")).toEqual({ x: 100, y: 200, width: 100, height: 100 });
  });

  test("zoomed about the pointer meanwhile it holds the point it was taken by", () => {
    const at = { x: 250, y: 150 };
    const zoomed = run(start, down(onA), move(at), wheel(0, -60, at, true));
    expect(zoomed.view.zoom).toBeGreaterThan(1);
    expect(rectOf(run(zoomed, up(at)), "a")).toEqual({ x: 200, y: 100, width: 100, height: 100 });
  });

  test("zoomed about a resting pointer, nothing moved: a click", () => {
    const done = run(start, down(onA), wheel(0, -60, onA, true), up(onA));
    expect(done.canvas).toBe(start.canvas);
    expect(done.selected).toEqual(["a"]);
  });

  test.for<[string, CanvasEvent]>([
    ["Escape", key("escape")],
    ["the browser taking the pointer", { type: "cancel", pointer: 1 }],
    ["the window losing the focus", { type: "cancel" }],
    [
      "a button that is up",
      { type: "move", pointer: 1, at: onA, time: 0, held: none, pressed: false },
    ],
    ["a release outside the canvas", up({ x: -20, y: 150 })],
  ])("%s calls it off", ([, event]) => {
    const b = run(start, down(onB), up(onB));
    const off = run(b, down(onA), move({ x: 300, y: 300 }), event);
    expect(off.gesture.kind).toBe("idle");
    expect(off.canvas).toBe(start.canvas);
    expect(off.shown).toBe(start.canvas);
    expect(off.preview).toBeUndefined();
    expect(off.selected).toEqual(["b"]);
    expect(steps(off)).toBe(0);
  });

  test("the preview says when letting go would call it off", () => {
    expect(run(start, down(onA), move({ x: -20, y: 150 })).preview?.accepted).toBe(false);
  });

  test("a pane made smaller under it changes whether it would be", () => {
    const to = { x: 700, y: 300 };
    const dragging = run(start, down(onA), move(to));
    expect(dragging.preview?.accepted).toBe(true);
    const resized = run(dragging, { type: "resize", size: { width: 600, height: 600 } });
    expect(resized.preview?.accepted).toBe(false);
  });

  test("nothing but Escape and the canvas moving counts in the middle of one", () => {
    const dragging = run(start, down(onA), move({ x: 300, y: 300 }));
    for (const name of ["remove", "undo", "selectAll", "left", "fit", "open"] as const) {
      expect(run(dragging, key(name))).toBe(dragging);
    }
    const other: CanvasEvent = {
      type: "down",
      pointer: 2,
      touch: true,
      at: onB,
      time: 0,
      held: none,
      scrollable: undefined,
    };
    expect(run(dragging, other).gesture).toBe(dragging.gesture);
  });

  test("changed elsewhere in the middle, it moves the card from where it is now", () => {
    const other = fromOk(openDocument(text.replace('"x":100,"y":100', '"x":200,"y":100')));
    const dragging = run(start, down(onA), move({ x: 170, y: 150 }), {
      type: "canvas",
      canvas: other.canvas,
      document: other,
    });
    expect(rectOf(run(dragging, up({ x: 180, y: 150 })), "a")?.x).toBe(230);
    const gone = fromOk(openDocument('{"nodes":[],"edges":[]}'));
    const left = run(dragging, { type: "canvas", canvas: gone.canvas, document: gone });
    expect(left.preview?.rects).toEqual([]);
    expect(run(left, up({ x: 180, y: 150 })).canvas).toBe(gone.canvas);
  });

  test("the arrow keys move what is selected, further with Shift; one after another is one step", () => {
    const a = run(start, down(onA), up(onA));
    const moved = run(a, key("right", 1000), key("right", 1500), key("down", 2000, shift));
    expect(rectOf(moved, "a")).toEqual({ x: 140, y: 200, width: 100, height: 100 });
    expect(moved.view).toEqual(start.view);
    expect(steps(moved)).toBe(1);
    const later = run(moved, key("left", 9000));
    expect(steps(later)).toBe(2);
    expect(rectOf(run(later, key("undo")), "a")?.x).toBe(140);
  });

  test("what the arrows take off the screen is followed", () => {
    const near = run(
      start,
      down({ x: 200, y: 460 }),
      up({ x: 200, y: 460 }),
      key("down", 0, shift),
    );
    expect(rectOf(near, "note")?.y).toBe(550);
    expect(near.view.y).toBeGreaterThan(0);
  });
});

describe("resizing", () => {
  const a = run(start, down(onA), up(onA));

  test.for<[string, Point, Point, Rect]>([
    [
      "the right",
      { x: 199, y: 150 },
      { x: 239, y: 190 },
      { x: 100, y: 100, width: 140, height: 100 },
    ],
    ["the left", { x: 98, y: 150 }, { x: 78, y: 150 }, { x: 80, y: 100, width: 120, height: 100 }],
    ["the top", { x: 150, y: 100 }, { x: 150, y: 120 }, { x: 100, y: 120, width: 100, height: 80 }],
    [
      "the bottom right corner",
      { x: 202, y: 202 },
      { x: 222, y: 212 },
      { x: 100, y: 100, width: 120, height: 110 },
    ],
    [
      "the top left corner",
      { x: 100, y: 100 },
      { x: 90, y: 80 },
      { x: 90, y: 80, width: 110, height: 120 },
    ],
  ])("by %s: the other side stays", ([, from, to, rect]) => {
    const dragging = run(a, down(from), move(to));
    expect(dragging.gesture.kind).toBe("resizing");
    expect(dragging.preview?.rects).toEqual([{ id: "a", rect }]);
    const done = run(dragging, up(to));
    expect(rectOf(done, "a")).toEqual(rect);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test("no smaller than the smallest, the other side staying where it is", () => {
    const small = run(a, down({ x: 100, y: 100 }), up({ x: 500, y: 500 }));
    expect(rectOf(small, "a")).toEqual({ x: 120, y: 140, width: 80, height: 60 });
  });

  test("the keys move the right side and the bottom, one after another as one step", () => {
    const larger = run(a, key("wider", 0), key("wider", 500), key("taller", 900));
    expect(rectOf(larger, "a")).toEqual({ x: 100, y: 100, width: 140, height: 120 });
    expect(larger.view).toEqual(start.view);
    expect(steps(larger)).toBe(1);
    expect(textOf(run(larger, key("undo")))).toBe(text);
    const smaller = run(a, key("narrower", 0), key("shorter", 100));
    expect(rectOf(smaller, "a")).toEqual({ x: 100, y: 100, width: 80, height: 80 });
  });

  test("the keys make it no smaller than the smallest, nor two things at once any other size", () => {
    const names = Array.from({ length: 9 }, (_, at) => at * 100);
    const small = run(
      a,
      ...names.flatMap((time) => [key("narrower", time), key("shorter", time + 50)]),
    );
    expect(rectOf(small, "a")).toEqual({ x: 100, y: 100, width: 80, height: 60 });
    const both = run(a, down(onB, shift), up(onB));
    expect(run(both, key("wider"))).toBe(both);
    expect(run(start, key("wider"))).toBe(start);
  });

  test("a side the keys take off the screen is followed", () => {
    const near = run(start, down({ x: 200, y: 500 }), up({ x: 200, y: 500 }));
    const large = run(near, key("taller", 0), key("taller", 100), key("taller", 200));
    expect(rectOf(large, "note")).toMatchObject({ y: 450, height: 160 });
    expect(large.view.y).toBeGreaterThan(0);
  });

  test("the pointer over a border says which one would be held", () => {
    const over = (at: Point) => run(a, { type: "hover", at }).grip;
    expect(over({ x: 202, y: 150 })).toBe("e");
    expect(over({ x: 100, y: 199 })).toBe("sw");
    expect(over(onA)).toBeUndefined();
    expect(run(start, { type: "hover", at: { x: 202, y: 150 } }).grip).toBeUndefined();
  });

  test("a click on a border keeps the card selected", () => {
    const at = { x: 204, y: 150 };
    expect(run(a, down(at), up(at)).selected).toEqual(["a"]);
  });
});

describe("removing", () => {
  test("takes the edges connected to it along, in one step", () => {
    const b = run(start, down(onB), up(onB), key("remove"));
    expect(b.canvas.nodes.map(({ id }) => id)).toEqual(["group", "a", "note"]);
    expect(b.canvas.edges).toEqual([]);
    expect(b.selected).toEqual([]);
    expect(textOf(run(b, key("undo")))).toBe(text);
    expect(run(b, key("undo"), key("redo")).canvas.edges).toEqual([]);
  });
});

describe("undoing", () => {
  test("what no longer fits a canvas changed elsewhere is said, and forgotten", () => {
    const moved = run(start, down(onA), up({ x: 250, y: 300 }));
    const other = fromOk(openDocument(text.replace('"x":100,"y":100', '"x":7,"y":100')));
    const outside = run(moved, { type: "canvas", canvas: other.canvas, document: other });
    const tried = run(outside, key("undo"));
    expect(tried.asks).toEqual({ say: "cannotUndo" });
    expect(tried.canvas).toBe(other.canvas);
    expect(steps(tried)).toBe(0);
  });
});

describe("where not all is allowed", () => {
  test("a canvas only looked at is moved by a drag from a card, and nothing is edited", () => {
    const looking = openCanvas(document.canvas, size, { x: 0, y: 0, zoom: 1 }, document);
    const done = run(looking, down(onA), up({ x: 100, y: 100 }));
    expect(done.view).toEqual({ x: 50, y: 50, zoom: 1 });
    const keys = run(looking, down(onA), up(onA), key("remove"), key("selectAll"), key("undo"));
    expect(keys.canvas).toBe(document.canvas);
    expect(keys.selected).toEqual(["a"]);
  });

  test("a finger moves the canvas, never a card", () => {
    const done = run(start, down(onA, none, true), up({ x: 100, y: 100 }));
    expect(done.canvas).toBe(start.canvas);
    expect(done.view).toEqual({ x: 50, y: 50, zoom: 1 });
  });

  test("the keys resize nothing there, and select one card", () => {
    const looked = run(start, { type: "allow", allowed: "none" }, down(onA), up(onA));
    expect(run(looked, key("wider"))).toBe(looked);
    expect(run(looked, { ...key("toggle"), card: "b" }).selected).toEqual(["b"]);
    const less = run(start, { type: "allow", allowed: "less" }, down(onA), up(onA));
    expect(run(less, key("wider"))).toBe(less);
  });

  test("over the size limit, cards are removed but not moved", () => {
    const less = run(start, { type: "allow", allowed: "less" });
    expect(run(less, down(onA), up({ x: 100, y: 100 })).canvas).toBe(start.canvas);
    expect(run(less, down(onA), up(onA), key("remove")).canvas.nodes).toHaveLength(3);
  });

  test("as blocks, only a drag from a selected card moves cards", () => {
    const far = run(openCanvas(document.canvas, size, { x: 0, y: 0, zoom: 0.1 }, document), {
      type: "allow",
      allowed: "all",
    });
    const at = { x: 15, y: 15 };
    const to = { x: 45, y: 15 };
    expect(run(far, down(at), up(to)).canvas).toBe(start.canvas);
    expect(rectOf(run(far, down(at), up(at), down(at), up(to)), "a")?.x).toBe(400);
  });
});
