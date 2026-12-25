import { describe, expect, test } from "vitest";
import { toCanvas } from "./viewport.ts";
import {
  type CanvasEvent,
  type CanvasState,
  openCanvas,
  parseCanvas,
  type Point,
  stepCanvas,
} from "./index.ts";

const parsed = parseCanvas(
  JSON.stringify({
    nodes: [
      { id: "group", type: "group", x: 0, y: 0, width: 600, height: 400, label: "一區" },
      { id: "a", type: "text", x: 100, y: 100, width: 100, height: 100, text: "甲" },
      { id: "b", type: "text", x: 300, y: 100, width: 100, height: 100, text: "乙" },
    ],
  }),
);
const canvas = parsed._tag === "Ok" ? parsed.value : { nodes: [], edges: [] };
const size = { width: 800, height: 600 };
/** Shown at its own size, so that screen points are canvas points. */
const start = openCanvas(canvas, size, { x: 0, y: 0, zoom: 1 });

const none = { command: false, shift: false, alt: false };
type Scrollable = Extract<CanvasEvent, { type: "down" }>["scrollable"];
const down = (
  at: Point,
  more: { pointer?: number; time?: number; touch?: boolean; scrollable?: Scrollable } = {},
) =>
  ({
    type: "down",
    pointer: more.pointer ?? 1,
    touch: more.touch ?? false,
    at,
    time: more.time ?? 0,
    held: none,
    scrollable: more.scrollable,
  }) satisfies CanvasEvent;
const move = (at: Point, pointer = 1) =>
  ({ type: "move", pointer, at, time: 0, held: none, pressed: true }) satisfies CanvasEvent;
const up = (at: Point, more: { pointer?: number; time?: number } = {}) =>
  ({
    type: "up",
    pointer: more.pointer ?? 1,
    at,
    time: more.time ?? 0,
    held: none,
  }) satisfies CanvasEvent;
const wheel = (
  dx: number,
  dy: number,
  more: { at?: Point; command?: boolean; shift?: boolean; scrollable?: string } = {},
) =>
  ({
    type: "wheel",
    at: more.at ?? { x: 0, y: 0 },
    dx,
    dy,
    unit: "pixel",
    time: 0,
    held: { ...none, command: more.command ?? false, shift: more.shift ?? false },
    scrollable: more.scrollable,
  }) satisfies CanvasEvent;
const key = (name: Extract<CanvasEvent, { type: "key" }>["key"], card?: string, time = 0) =>
  ({ type: "key", key: name, card, time, held: none }) satisfies CanvasEvent;
const tick = (time: number) => ({ type: "tick", time }) satisfies CanvasEvent;

const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);

const empty = { x: 500, y: 300 };
const onA = { x: 150, y: 150 };
const onB = { x: 350, y: 150 };

describe("moving", () => {
  test("dragging empty canvas, inside a group too, moves it along with the pointer", () => {
    const dragging = run(start, down(empty), move({ x: 480, y: 270 }));
    expect(dragging.gesture.kind).toBe("panning");
    expect(dragging.view).toEqual({ x: 20, y: 30, zoom: 1 });
    const done = run(dragging, up({ x: 400, y: 200 }));
    expect(done.gesture.kind).toBe("idle");
    expect(done.view).toEqual({ x: 100, y: 100, zoom: 1 });
  });

  test("a release alone, no move told before it, still moves", () => {
    expect(run(start, down(empty), up({ x: 400, y: 200 })).view).toEqual({
      x: 100,
      y: 100,
      zoom: 1,
    });
  });

  test("dragging from a card moves the canvas too, and selects nothing", () => {
    const done = run(start, down(onA), move({ x: 250, y: 150 }), up({ x: 250, y: 150 }));
    expect(done.view).toEqual({ x: -100, y: 0, zoom: 1 });
    expect(done.selected).toEqual([]);
  });

  test("up to 4 pixels is a click, not a drag", () => {
    const pressed = run(start, down(onA), move({ x: 154, y: 150 }));
    expect(pressed.gesture.kind).toBe("pressed");
    expect(run(pressed, up({ x: 154, y: 150 }))).toMatchObject({
      view: start.view,
      selected: ["a"],
    });
  });

  test("the wheel moves it, sideways with Shift", () => {
    expect(run(start, wheel(10, 40)).view).toEqual({ x: 10, y: 40, zoom: 1 });
    expect(run(start, wheel(0, 40, { shift: true })).view).toEqual({ x: 40, y: 0, zoom: 1 });
    // Where the browser already turned it sideways, it stays so.
    expect(run(start, wheel(40, 0, { shift: true })).view).toEqual({ x: 40, y: 0, zoom: 1 });
  });

  test("a wheel that counts lines or pages moves further", () => {
    expect(run(start, { ...wheel(0, 3), unit: "line" }).view.y).toBe(90);
    expect(run(start, { ...wheel(0, 1), unit: "page" }).view.y).toBe(600);
  });

  test("the wheel moves it in the middle of a drag, and the pointer goes on from there", () => {
    const state = run(start, down(empty), move({ x: 480, y: 300 }), wheel(0, 50));
    expect(state.view).toEqual({ x: 20, y: 50, zoom: 1 });
    expect(run(state, up({ x: 480, y: 290 })).view).toEqual({ x: 20, y: 60, zoom: 1 });
  });

  test("the arrow keys move it", () => {
    const moved = run(start, key("right"), key("down"), key("down"), key("left"), key("up"));
    expect(moved.view.x).toBe(0);
    expect(moved.view.y).toBeGreaterThan(0);
  });

  test("another pointer or button does not disturb a drag", () => {
    const state = run(
      start,
      down(empty),
      move({ x: 9, y: 9 }, 7),
      up({ x: 9, y: 9 }, { pointer: 7 }),
    );
    expect(state.view).toEqual(start.view);
    expect(state.gesture.kind).toBe("pressed");
  });
});

describe("zooming", () => {
  test("the wheel with the command key zooms about the pointer", () => {
    const zoomed = run(start, wheel(0, -50, { at: onB, command: true })).view;
    expect(zoomed.zoom).toBeGreaterThan(1);
    const under = toCanvas(zoomed, onB);
    expect(under.x).toBeCloseTo(onB.x);
    expect(under.y).toBeCloseTo(onB.y);
    expect(run(start, wheel(0, 50, { at: onB, command: true })).view.zoom).toBeLessThan(1);
  });

  test("two fingers zoom about where they are, and move", () => {
    const pinching = run(
      start,
      down({ x: 300, y: 300 }, { pointer: 1, touch: true }),
      down({ x: 400, y: 300 }, { pointer: 2, touch: true }),
      move({ x: 250, y: 320 }, 1),
      move({ x: 450, y: 320 }, 2),
    );
    expect(pinching.gesture.kind).toBe("pinching");
    expect(pinching.view.zoom).toBeCloseTo(2);
    expect(toCanvas(pinching.view, { x: 350, y: 320 })).toEqual({ x: 350, y: 300 });
    // The finger left goes on moving it, without a jump, and is no tap.
    const lifted = run(pinching, up({ x: 450, y: 320 }, { pointer: 2 }));
    expect(lifted.view).toEqual(pinching.view);
    expect(lifted.gesture.kind).toBe("panning");
    const done = run(lifted, move({ x: 270, y: 320 }, 1), up({ x: 270, y: 320 }, { pointer: 1 }));
    expect(done.view.x).toBeCloseTo(pinching.view.x - 10);
    expect(done).toMatchObject({ selected: [], gesture: { kind: "idle" } });
  });

  test("the buttons and keys zoom about the middle, along the way there", () => {
    const flying = run(start, key("zoomIn", undefined, 1000));
    expect(flying.view).toEqual(start.view);
    const half = run(flying, tick(1100));
    expect(half.view.zoom).toBeGreaterThan(1);
    const done = run(half, tick(2000));
    expect(done.flight).toBeUndefined();
    expect(done.view.zoom).toBeGreaterThan(half.view.zoom);
    expect(toCanvas(done.view, { x: 400, y: 300 })).toEqual({ x: 400, y: 300 });
    // Pressed again on the way, it goes on from where the first was going.
    const twice = run(half, key("zoomIn", undefined, 1100), tick(3000));
    expect(twice.view.zoom).toBeCloseTo(done.view.zoom ** 2);
    expect(run(done, key("zoomOut", undefined, 2000), tick(9000)).view.zoom).toBeCloseTo(1);
  });

  test("seeing all of it shows every node", () => {
    const away = run(start, wheel(9000, 9000), key("fit"), tick(9000));
    expect(away.view).toEqual(openCanvas(canvas, size).view);
  });

  test("a press stops it on its way", () => {
    const stopped = run(start, key("zoomIn"), tick(100), down(empty));
    expect(stopped.flight).toBeUndefined();
    expect(run(stopped, tick(9000)).view).toEqual(stopped.view);
  });
});

describe("cancelling", () => {
  const panning = run(start, down(empty), move({ x: 480, y: 270 }));

  test("ends the drag where it is, whatever cancels it", () => {
    for (const cancel of [
      { type: "cancel" },
      { type: "cancel", pointer: 1 },
      key("escape"),
    ] satisfies readonly CanvasEvent[]) {
      const cancelled = run(panning, cancel);
      expect(cancelled.gesture.kind).toBe("idle");
      expect(cancelled.view).toEqual(panning.view);
      // What the pointer does after that is no drag and no click.
      const after = run(cancelled, move({ x: 0, y: 0 }), up({ x: 0, y: 0 }));
      expect(after.view).toEqual(panning.view);
    }
  });

  test("a press that is cancelled is no click", () => {
    expect(run(start, down(onA), { type: "cancel" }, up(onA)).selected).toEqual([]);
  });

  test("a pinch ends as a whole", () => {
    const pinching = run(
      start,
      down({ x: 300, y: 300 }, { pointer: 1, touch: true }),
      down({ x: 400, y: 300 }, { pointer: 2, touch: true }),
      { type: "cancel", pointer: 2 },
    );
    expect(pinching.gesture.kind).toBe("idle");
  });

  test("a pointer that is not part of it cancels nothing", () => {
    // A released pointer loses its capture just after.
    expect(run(panning, { type: "cancel", pointer: 7 })).toEqual(panning);
  });
});

describe("a finger on a selected card whose content is taller than it", () => {
  const scrollable = { card: "a", top: 40 };
  const finger = (more: object = {}) => ({ touch: true, scrollable, ...more });
  const selected = run(start, down(onA), up(onA));

  test("scrolls the content, which follows it, and not the canvas", () => {
    const scrolling = run(selected, down(onA, finger()), move({ x: 170, y: 120 }));
    expect(scrolling.gesture.kind).toBe("scrolling");
    expect(scrolling).toMatchObject({ view: start.view, asks: { scrollTo: "a", top: 70 } });
    // Only where it was put down and where it is count.
    const back = run(scrolling, move({ x: 0, y: 900 }), move({ x: 150, y: 140 }));
    expect(back.asks).toEqual({ scrollTo: "a", top: 50 });
    const done = run(back, up({ x: 150, y: 100 }));
    expect(done).toMatchObject({
      gesture: { kind: "idle" },
      selected: ["a"],
      asks: { scrollTo: "a", top: 90 },
    });
  });

  test("the content follows at any zoom", () => {
    const large = openCanvas(canvas, size, { x: 0, y: 0, zoom: 2 });
    const at = { x: 300, y: 300 };
    const state = run(large, down(at), up(at), down(at, finger()), move({ x: 300, y: 240 }));
    expect(state.asks).toEqual({ scrollTo: "a", top: 70 });
  });

  test("hardly moved it is a tap, and two open the card", () => {
    const first = run(selected, down(onA, finger()), up(onA));
    expect(first).toMatchObject({ gesture: { kind: "idle" }, selected: ["a"] });
    expect(run(start, down(onA), up(onA), down(onA, finger()), up(onA)).asks).toEqual({
      open: "a",
    });
  });

  test("anywhere else, with a mouse and where no content shows it moves the canvas", () => {
    const to = { x: 150, y: 100 };
    expect(run(start, down(onA, finger()), move(to)).gesture.kind).toBe("panning");
    expect(run(selected, down(onA, { touch: true }), move(to)).gesture.kind).toBe("panning");
    expect(run(selected, down(onA, { scrollable }), move(to)).gesture.kind).toBe("panning");
    const names = openCanvas(canvas, size, { x: 0, y: 0, zoom: 0.3 });
    const at = { x: 45, y: 45 };
    const there = run(names, down(at), up(at), down(at, finger()), move({ x: 45, y: 90 }));
    expect(there.selected).toEqual(["a"]);
    expect(there.gesture.kind).toBe("panning");
  });

  test("a second finger zooms, whatever the first scrolled", () => {
    const pinching = run(
      selected,
      down({ x: 150, y: 150 }, finger()),
      move({ x: 150, y: 100 }),
      down({ x: 250, y: 100 }, finger({ pointer: 2 })),
      move({ x: 350, y: 100 }, 2),
    );
    expect(pinching.gesture.kind).toBe("pinching");
    expect(pinching.view.zoom).toBeCloseTo(2);
    expect(pinching.asks).toBeUndefined();
  });

  test("is cancelled as any other gesture", () => {
    for (const cancel of [
      { type: "cancel", pointer: 1 },
      { type: "cancel" },
      key("escape"),
    ] satisfies readonly CanvasEvent[]) {
      const state = run(selected, down(onA, finger()), move({ x: 150, y: 100 }), cancel);
      expect(state).toMatchObject({ gesture: { kind: "idle" }, selected: ["a"], asks: undefined });
      expect(run(state, move({ x: 150, y: 50 })).asks).toBeUndefined();
    }
  });
});

test("the keys that go by pages, to the start and to the end scroll the selected card", () => {
  const selected = run(start, down(onA), up(onA));
  expect(run(selected, key("pageDown", "a")).asks).toEqual({ scrollBy: "a", pages: 1 });
  expect(run(selected, key("pageUp")).asks).toEqual({ scrollBy: "a", pages: -1 });
  expect(run(selected, key("start")).asks).toEqual({ scrollBy: "a", pages: -Infinity });
  expect(run(selected, key("end")).asks).toEqual({ scrollBy: "a", pages: Infinity });
  expect(run(selected, key("pageDown")).view).toEqual(start.view);
  expect(run(start, key("pageDown", "a")).asks).toBeUndefined();
  const names = openCanvas(canvas, size, { x: 0, y: 0, zoom: 0.3 });
  expect(run(names, key("select", "a"), key("pageDown", "a")).asks).toBeUndefined();
});

describe("a trackpad's pinch told as a gesture of its own, as desktop Safari does", () => {
  const zoomStart = { type: "zoomStart", at: onB } satisfies CanvasEvent;
  const zoomTo = (scale: number, at: Point = onB) =>
    ({ type: "zoomTo", at, scale }) satisfies CanvasEvent;
  const zoomEnd = { type: "zoomEnd" } satisfies CanvasEvent;

  test("zooms about the pointer, by how far it went since its start", () => {
    const zooming = run(start, zoomStart, zoomTo(9), zoomTo(1.5));
    expect(zooming.gesture.kind).toBe("zooming");
    expect(zooming.view.zoom).toBeCloseTo(1.5);
    expect(toCanvas(zooming.view, onB).x).toBeCloseTo(onB.x);
    expect(toCanvas(zooming.view, onB).y).toBeCloseTo(onB.y);
    const done = run(zooming, zoomEnd);
    expect(done).toMatchObject({ view: zooming.view, gesture: { kind: "idle" } });
    expect(run(done, zoomTo(3)).view).toEqual(done.view);
    expect(run(start, zoomStart, zoomTo(9)).view.zoom).toBe(2);
  });

  test("what the fingers of a touch screen zoom already is not zoomed again", () => {
    // iOS tells of the same pinch both ways.
    const touch = (x: number, pointer: number) =>
      down({ x, y: 300 }, { pointer, touch: true }) satisfies CanvasEvent;
    const pinching = run(start, touch(300, 1), touch(400, 2), zoomStart);
    const moves = [move({ x: 250, y: 300 }, 1), zoomTo(1.5), move({ x: 450, y: 300 }, 2)];
    const both = run(pinching, ...moves, zoomTo(2));
    expect(both.gesture.kind).toBe("pinching");
    expect(both.view.zoom).toBeCloseTo(2);
    // Nor when it is told of first, or ends first.
    const first = run(start, zoomStart, touch(300, 1), zoomTo(1.5), touch(400, 2), ...moves);
    expect(first.view.zoom).toBeCloseTo(2);
    expect(run(both, zoomEnd).gesture.kind).toBe("pinching");
  });

  test("is cancelled as any other gesture", () => {
    const zooming = run(start, zoomStart, zoomTo(1.5));
    for (const cancel of [{ type: "cancel" }, key("escape")] satisfies readonly CanvasEvent[]) {
      const cancelled = run(zooming, cancel, zoomTo(1.8));
      expect(cancelled).toMatchObject({ view: zooming.view, gesture: { kind: "idle" } });
    }
  });

  test("the canvas moved meanwhile stays under the pointer", () => {
    const state = run(start, zoomStart, zoomTo(1.5), key("right"));
    expect(run(state, zoomTo(1.5)).view.x).toBeCloseTo(state.view.x);
  });
});

test("a mouse that moves with its button up ends the drag whose release never came", () => {
  const panning = run(start, down(empty), move({ x: 480, y: 270 }));
  const over = run(panning, { ...move({ x: 100, y: 100 }), pressed: false });
  expect(over).toMatchObject({ view: panning.view, gesture: { kind: "idle" } });
  expect(run(start, { ...move(onA), pressed: false })).toBe(start);
});

describe("cards", () => {
  test("a click selects a card, and one on empty canvas or Escape selects none", () => {
    const selected = run(start, down(onA), up(onA));
    expect(selected.selected).toEqual(["a"]);
    expect(run(selected, down(onB), up(onB)).selected).toEqual(["b"]);
    expect(run(selected, down(empty), up(empty)).selected).toEqual([]);
    expect(run(selected, key("escape")).selected).toEqual([]);
  });

  test("the wheel is left to a selected card that scrolls, and to no other", () => {
    const selected = run(start, down(onA), up(onA));
    const over = run(selected, wheel(0, 50, { at: onA, scrollable: "a" }));
    expect(over).toMatchObject({ view: start.view, asks: { scroll: "a" } });
    expect(run(selected, wheel(0, 50, { at: onB, scrollable: "b" })).view.y).toBe(50);
    expect(run(selected, wheel(0, 50, { at: onA })).view.y).toBe(50);
    expect(
      run(selected, wheel(0, 50, { at: onA, scrollable: "a", command: true })).view.zoom,
    ).toBeLessThan(1);
  });

  test("a double click asks to open the card, once", () => {
    const first = run(start, down(onA, { time: 0 }), up(onA, { time: 50 }));
    expect(first.asks).toBeUndefined();
    const opened = run(first, down(onA, { time: 200 }), up(onA, { time: 250 }));
    expect(opened.asks).toEqual({ open: "a" });
    expect(run(opened, move(onA)).asks).toBeUndefined();
    const third = run(opened, down(onA, { time: 300 }), up(onA, { time: 350 }));
    expect(third.asks).toBeUndefined();
  });

  test("two clicks far apart in time, or on two cards, open nothing", () => {
    const first = run(start, down(onA), up(onA));
    expect(run(first, down(onA, { time: 900 }), up(onA, { time: 900 })).asks).toBeUndefined();
    expect(run(first, down(onB, { time: 9 }), up(onB, { time: 9 })).asks).toBeUndefined();
  });

  test("the keys open and select the card with the focus", () => {
    expect(run(start, key("open", "a")).asks).toEqual({ open: "a" });
    expect(run(start, key("select", "b")).selected).toEqual(["b"]);
    expect(run(start, key("open"))).toMatchObject({ selected: [] });
  });

  test("a card that gets the focus off the screen is brought onto it", () => {
    const away = run(start, wheel(5000, 0));
    const shown = run(away, { type: "focus", node: "a" });
    expect(shown.view.x).toBeLessThanOrEqual(100);
    expect(run(start, { type: "focus", node: "a" }).view).toEqual(start.view);
  });

  test("a place typed at off the screen is brought onto it, no further than it takes", () => {
    const rect = { x: 900, y: 100, width: 2, height: 20 };
    const shown = run(start, wheel(1000, 0), { type: "reveal", rect });
    expect(shown.view).toMatchObject({ x: 876, zoom: 1 });
    expect(run(shown, { type: "reveal", rect })).toBe(shown);
  });

  test("the canvas read again keeps the view and what is still selected", () => {
    const selected = run(start, down(onA), up(onA), wheel(0, 30));
    const without = { ...canvas, nodes: canvas.nodes.filter(({ id }) => id !== "a") };
    expect(run(selected, { type: "canvas", canvas })).toMatchObject({ selected: ["a"] });
    expect(run(selected, { type: "canvas", canvas: without })).toMatchObject({
      selected: [],
      view: selected.view,
    });
  });
});

describe("going to something found", () => {
  const board = parseCanvas(
    JSON.stringify({
      nodes: [
        { id: "group", type: "group", x: 4000, y: 0, width: 3000, height: 1000, label: "一區" },
        { id: "a", type: "file", x: 5000, y: 5000, width: 400, height: 400, file: "甲.md" },
        { id: "tall", type: "file", x: 0, y: 5000, width: 400, height: 1200, file: "乙.md" },
      ],
    }),
  );
  const large = board._tag === "Ok" ? board.value : { nodes: [], edges: [] };
  const openAt = (zoom: number) => openCanvas(large, size, { x: 0, y: 0, zoom });
  const goTo = (node: string) => ({ type: "goTo", node, time: 0 }) satisfies CanvasEvent;
  const middle = { x: 400, y: 300 };

  test("flies there, the card in the middle, selected, large enough to read", () => {
    const flying = run(openAt(0.05), goTo("a"));
    expect(flying).toMatchObject({ selected: ["a"], view: { x: 0, y: 0, zoom: 0.05 } });
    const there = run(flying, tick(9000));
    expect(toCanvas(there.view, middle)).toMatchObject({ x: 5200, y: 5200 });
    expect(there).toMatchObject({ detail: "content", flight: undefined });
    expect(there.view.zoom).toBeCloseTo(0.6);
  });

  test("a zoom that shows content stays as it is", () => {
    for (const zoom of [0.5, 1.2]) {
      expect(run(openAt(zoom), goTo("a"), tick(9000)).view.zoom).toBe(zoom);
    }
    // Between the two levels only names may show there.
    expect(run(openAt(0.46), goTo("a"), tick(9000)).view.zoom).toBeCloseTo(0.6);
  });

  test("a card larger than the pane fits in it", () => {
    const { view } = run(openAt(1), goTo("tall"), tick(9000));
    // 1200 high in 600, with a margin.
    expect(view.zoom).toBeCloseTo(0.46);
    expect(toCanvas(view, middle).x).toBeCloseTo(200);
    expect(toCanvas(view, middle).y).toBeCloseTo(5600);
  });

  test("all of a group is shown, and what was selected no more", () => {
    const { view, selected } = run(openAt(1), goTo("a"), goTo("group"), tick(9000));
    expect(selected).toEqual([]);
    // 3000 wide in 800, with a margin.
    expect(view.zoom).toBeCloseTo(0.2453);
    expect(toCanvas(view, middle).x).toBeCloseTo(5500);
    expect(toCanvas(view, middle).y).toBeCloseTo(500);
  });

  test("the focus put there on the way does not cut the way short, one put elsewhere does", () => {
    const flying = run(openAt(0.05), goTo("a"), { type: "focus", node: "a" });
    expect(flying.view.zoom).toBe(0.05);
    expect(run(flying, tick(9000)).view.zoom).toBeCloseTo(0.6);
    const elsewhere = run(flying, { type: "focus", node: "tall" });
    expect(elsewhere.flight).toBeUndefined();
  });

  test("what is not there anymore changes nothing", () => {
    const before = openAt(1);
    expect(run(before, goTo("gone"))).toBe(before);
  });
});

describe("how much shows, and the name a block says", () => {
  const far = openCanvas(canvas, size, { x: 0, y: 0, zoom: 0.1 });
  const over = (at: Point | undefined) => ({ type: "hover", at }) satisfies CanvasEvent;
  const inA = { x: 15, y: 15 };

  test("follows the zoom, by hand and on the way of a button", () => {
    expect(start.detail).toBe("content");
    expect(far.detail).toBe("blocks");
    // Each of these is a zoom of e^-0.48, about 0.62.
    const out = wheel(0, 80, { command: true });
    const zoomed = [out, out].reduce(stepCanvas, start);
    expect(zoomed.view.zoom).toBeCloseTo(0.383, 3);
    expect(zoomed.detail).toBe("names");
    const fitting = stepCanvas(far, {
      type: "key",
      key: "fit",
      card: undefined,
      time: 0,
      held: none,
    });
    expect(fitting.detail).toBe("blocks");
    expect(stepCanvas(fitting, { type: "tick", time: Infinity }).detail).toBe("content");
  });

  test("the pointer over a block, and only over one, says which card it is", () => {
    const hovering = stepCanvas(far, over(inA));
    expect(hovering.hovered).toEqual({ card: "a", at: inA });
    expect(stepCanvas(hovering, over({ x: 50, y: 50 })).hovered).toBeUndefined();
    expect(stepCanvas(hovering, over(undefined)).hovered).toBeUndefined();
    expect(stepCanvas(start, over({ x: 150, y: 150 })).hovered).toBeUndefined();
  });

  test("moving, zooming and pressing take the name away", () => {
    const hovering = stepCanvas(far, over(inA));
    for (const event of [
      wheel(0, 5),
      wheel(0, 5, { command: true }),
      down(inA),
      { type: "canvas", canvas: { nodes: [], edges: [] } },
    ] satisfies CanvasEvent[]) {
      expect(stepCanvas(hovering, event).hovered).toBeUndefined();
    }
    expect([down(inA), over(inA)].reduce(stepCanvas, far).hovered).toBeUndefined();
  });

  test("the pointer moving where nothing says a name changes nothing", () => {
    expect(stepCanvas(start, over({ x: 150, y: 150 }))).toBe(start);
  });

  test("the wheel moves the canvas over a selected card that shows no content", () => {
    const at = { x: 40, y: 40 };
    const names = openCanvas(canvas, size, { x: 0, y: 0, zoom: 0.3 });
    const selected = [down(at), up(at)].reduce(stepCanvas, names);
    expect(selected.selected).toEqual(["a"]);
    const after = stepCanvas(selected, wheel(0, 30, { at, scrollable: "a" }));
    expect(after.asks).toBeUndefined();
    expect(after.view.y).toBeCloseTo(100);
  });
});
