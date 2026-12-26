import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasState,
  documentText,
  imageCardSize,
  newFileCard,
  openCanvas,
  openDocument,
  placedAside,
  type Point,
  stepCanvas,
} from "./index.ts";

// Dragging a file of the vault in from the sidebar, and what a new card of one is.

const value = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");
const FILE = `{
\t"nodes":[
\t\t{"id":"a","type":"text","text":"\\u7532","x":100,"y":100,"width":100,"height":100,"new":1}
\t],
\t"edges":[]
}`;
const document = value(openDocument(FILE));
const size = { width: 800, height: 600 };
const none = { command: false, shift: false, alt: false };
const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);
const at = (zoom: number, allowed: CanvasState["allowed"] = "all") =>
  run(openCanvas(document.canvas, size, { x: 0, y: 0, zoom }, document), {
    type: "allow",
    allowed,
  });
const start = at(1);

/** The sidebar is left of the canvas. */
const row = { x: -120, y: 200 };
const card = newFileCard("n", "札記/茶.md", { x: 0, y: 0 });
const take = (from = row) => ({ type: "take", pointer: 1, at: from, card }) satisfies CanvasEvent;
const move = (to: Point, pressed = true) =>
  ({ type: "move", pointer: 1, at: to, time: 0, held: none, pressed }) satisfies CanvasEvent;
const up = (to: Point) =>
  ({ type: "up", pointer: 1, at: to, time: 0, held: none }) satisfies CanvasEvent;
const key = (name: "escape" | "undo") =>
  ({ type: "key", key: name, card: undefined, time: 0, held: none }) satisfies CanvasEvent;
const wheel = (where: Point, dy: number, command: boolean) =>
  ({
    type: "wheel",
    at: where,
    dx: 0,
    dy,
    unit: "pixel",
    time: 0,
    held: { ...none, command },
    scrollable: undefined,
  }) satisfies CanvasEvent;
const sized = { type: "sized", card: "n", size: { width: 400, height: 200 } } satisfies CanvasEvent;

const textOf = ({ editing }: CanvasState) =>
  editing === undefined ? undefined : documentText(editing.document);
const steps = ({ editing }: CanvasState) => editing?.undos.length;
const added = ({ canvas }: CanvasState) => canvas.nodes.find(({ id }) => id === "n");

describe("a file dragged in from the sidebar", () => {
  test("is a card of 400 by 400 with its middle where it is let go, selected, as one step", () => {
    const dragging = run(start, take(), move({ x: 300, y: 250 }));
    expect(dragging.gesture.kind).toBe("adding");
    expect(dragging.preview).toMatchObject({
      ids: ["n"],
      rects: [{ id: "n", rect: { x: 100, y: 50, width: 400, height: 400 } }],
      accepted: true,
    });
    expect(dragging.canvas).toBe(start.canvas);
    // Nothing of the canvas is drawn anew for it.
    expect(dragging.shown).toBe(start.shown);
    const done = run(dragging, up({ x: 400, y: 300 }));
    expect(added(done)).toMatchObject({
      kind: "file",
      file: "札記/茶.md",
      rect: { x: 200, y: 100, width: 400, height: 400 },
    });
    expect(done).toMatchObject({ selected: ["n"], gesture: { kind: "idle" } });
    expect(done.asks).toBeUndefined();
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(FILE);
  });

  test("goes where the pointer is at any zoom, to whole pixels", () => {
    const done = run(at(0.3), take(), up({ x: 100, y: 200 }));
    expect(added(done)?.rect).toEqual({ x: 133, y: 467, width: 400, height: 400 });
  });

  test("let go within 4 pixels of the press is a click of the list's own, and nothing here", () => {
    const selected = run(start, { type: "select", ids: ["a"] });
    const near = { x: row.x + 4, y: row.y };
    for (const events of [[up(near)], [move({ x: 300, y: 300 }), up(near)]]) {
      const done = run(selected, take(), ...events);
      expect(done.asks).toEqual({ letClick: true });
      expect(done).toMatchObject({ selected: ["a"], gesture: { kind: "idle" } });
      expect(done.canvas).toBe(start.canvas);
      expect(done.click).toBeUndefined();
    }
  });

  test("moved on the way, its file is where it is now; one of another file stays", () => {
    const movedTo = (file: string) => (file === "札記/茶.md" ? "紅茶.md" : undefined);
    const moves = { type: "carriedMoved", movedTo } satisfies CanvasEvent;
    for (const events of [
      [moves, move({ x: 300, y: 250 })],
      [move({ x: 300, y: 250 }), moves],
    ]) {
      const dragging = run(start, take(), ...events);
      expect(dragging.preview?.adds).toMatchObject({ file: "紅茶.md" });
      expect(added(run(dragging, up({ x: 400, y: 300 })))).toMatchObject({ file: "紅茶.md" });
    }
    const dragging = run(start, take(), move({ x: 300, y: 250 }));
    expect(run(dragging, { type: "carriedMoved", movedTo: () => undefined })).toBe(dragging);
    expect(run(start, moves)).toBe(start);
  });

  test("its file gone on the way, it is called off; another's going does nothing to it", () => {
    const dragging = run(start, take(), move({ x: 300, y: 250 }));
    const gone = (path: string) =>
      run(dragging, { type: "filesGone", isGone: (file) => file === path });
    expect(gone("札記/茶.md")).toMatchObject({ gesture: { kind: "idle" }, preview: undefined });
    expect(gone("別的.md")).toBe(dragging);
  });

  test.for<[string, CanvasEvent]>([
    ["Escape", key("escape")],
    ["the browser taking the pointer", { type: "cancel", pointer: 1 }],
    ["the window losing the focus, or leaving", { type: "cancel" }],
    ["a release that went elsewhere", move({ x: 300, y: 300 }, false)],
    ["letting go over the sidebar", up({ x: -50, y: 300 })],
    ["letting go under the window", up({ x: 300, y: 900 })],
  ])("is called off by %s", ([, end]) => {
    const selected = run(start, { type: "select", ids: ["a"] });
    const done = run(selected, take(), move({ x: 300, y: 300 }), end);
    expect(done).toMatchObject({ gesture: { kind: "idle" }, selected: ["a"] });
    expect(done.canvas).toBe(start.canvas);
    expect(done.preview).toBeUndefined();
    expect(done.asks).toBeUndefined();
    expect(run(done, up({ x: 300, y: 300 })).canvas).toBe(start.canvas);
  });

  test("the canvas moved and zoomed by the wheel meanwhile, it stays under the pointer", () => {
    const to = { x: 300, y: 250 };
    const wheeled = run(start, take(), move(to), wheel(to, 100, false), wheel(to, 60, true));
    const { zoom } = wheeled.view;
    expect(zoom).toBeLessThan(1);
    const { x, y } = wheeled.preview?.rects[0]?.rect ?? panic("no preview");
    expect((x + 200 - wheeled.view.x) * zoom).toBeCloseTo(300, 0);
    expect((y + 200 - wheeled.view.y) * zoom).toBeCloseTo(250, 0);
    expect(added(run(wheeled, up(to)))?.rect).toMatchObject({ x, y });
  });

  test("the canvas moving under a press on the sidebar makes no drag of it", () => {
    const pressed = run(start, take(), wheel({ x: 300, y: 300 }, 100, false));
    expect(pressed.gesture.kind).toBe("pressed");
  });

  test("nothing is added where nothing may be", () => {
    for (const allowed of ["less", "none"] as const) {
      expect(run(at(1, allowed), take()).gesture.kind).toBe("idle");
      const pressed = run(start, take(), { type: "allow", allowed });
      const done = run(pressed, move({ x: 300, y: 300 }), up({ x: 300, y: 300 }));
      expect(done.canvas).toBe(start.canvas);
    }
  });

  test("the file read as no canvas meanwhile, there is nothing to add it to", () => {
    const dragging = run(start, take(), move({ x: 300, y: 300 }));
    const done = run(dragging, { type: "canvas", canvas: start.canvas }, up({ x: 300, y: 300 }));
    expect(added(done)).toBeUndefined();
    expect(done.gesture.kind).toBe("idle");
  });

  test("an image has its own proportions once they are known, about the same middle", () => {
    const place = { x: 200, y: 200, width: 400, height: 200 };
    const before = run(start, take(), sized, move({ x: 10, y: 10 }), up({ x: 400, y: 300 }));
    expect(added(before)?.rect).toEqual(place);
    const during = run(start, take(), move({ x: 400, y: 300 }), sized);
    expect(during.preview?.rects[0]?.rect).toEqual(place);
    const after = run(start, take(), up({ x: 400, y: 300 }), sized);
    expect(added(after)?.rect).toEqual(place);
    for (const each of [before, after]) {
      expect(steps(each)).toBe(1);
      expect(textOf(run(each, key("undo")))).toBe(FILE);
    }
  });

  test("known only after something else was done, they come too late", () => {
    const done = run(start, take(), up({ x: 400, y: 300 }), {
      type: "edit",
      edits: [{ type: "changeNode", id: "n", to: { color: "1" } }],
    });
    expect(run(done, sized).canvas).toBe(done.canvas);
    const undone = run(start, take(), up({ x: 400, y: 300 }), key("undo"), sized);
    expect(textOf(undone)).toBe(FILE);
  });

  test("where it goes depends on the press and the release alone; undone, the file is as it was", () => {
    const point = fc.record({
      x: fc.integer({ min: -300, max: 900 }),
      y: fc.integer({ min: -100, max: 700 }),
    });
    fc.assert(
      fc.property(fc.array(point), point, (between, to) => {
        const direct = run(start, take(), up(to));
        const wandered = run(start, take(), ...between.map((each) => move(each)), up(to));
        expect(textOf(wandered)).toBe(textOf(direct));
        expect(wandered.selected).toEqual(direct.selected);
        expect(wandered.asks).toEqual(direct.asks);
        expect(textOf(run(wandered, key("undo")))).toBe(FILE);
      }),
    );
  });
});

describe("a new card of a file", () => {
  test("of an image is as large as it, at most 400 along its longer side and no smaller than a card may be", () => {
    expect(imageCardSize({ width: 1600, height: 900 })).toEqual({ width: 400, height: 225 });
    expect(imageCardSize({ width: 300, height: 1200 })).toEqual({ width: 100, height: 400 });
    expect(imageCardSize({ width: 320, height: 200 })).toEqual({ width: 320, height: 200 });
    expect(imageCardSize({ width: 16, height: 16 })).toEqual({ width: 80, height: 60 });
    expect(imageCardSize({ width: 0, height: 0 })).toEqual({ width: 400, height: 400 });
  });

  test("goes a little aside of one in the very same place", () => {
    const place = { x: 100, y: 100, width: 400, height: 400 };
    expect(placedAside(place, start.canvas.nodes)).toEqual({ ...place, x: 120, y: 120 });
    expect(placedAside({ ...place, x: 90 }, start.canvas.nodes)).toEqual({ ...place, x: 90 });
  });
});
