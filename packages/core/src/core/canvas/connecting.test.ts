// Edges (連線) on a canvas (白板): drawn from a dot, taken elsewhere by an
// end, selected however thin they are; and groups (群組) that take what is in
// them along. As sequences of events; the browser's part is for
// canvas-edges.test.tsx and canvas-groups.test.tsx.
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasState,
  documentText,
  dotsShown,
  handlesShown,
  openCanvas,
  openDocument,
  type Point,
  stepCanvas,
} from "./index.ts";

const fromOk = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");

const node = (id: string, x: number, y: number, width = 100, height = 100) =>
  `{"id":"${id}","type":"text","text":"${id}","x":${x},"y":${y},"width":${width},"height":${height}}`;
const AB = '{"id":"ab","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left"}';
const text = `{
\t"nodes":[
\t\t{"id":"g","type":"group","x":50,"y":300,"width":400,"height":250,"label":"一區"},
\t\t${node("a", 100, 100)},
\t\t${node("b", 400, 100)},
\t\t${node("c", 600, 100, 100, 200)},
\t\t${node("in", 100, 350)},
\t\t${node("half", 400, 400)}
\t],
\t"edges":[
\t\t${AB}
\t]
}`;
const document = fromOk(openDocument(text));
const size = { width: 900, height: 700 };

const none = { command: false, shift: false, alt: false };
const shift = { ...none, shift: true };
const down = (at: Point, more: Partial<Extract<CanvasEvent, { type: "down" }>> = {}) =>
  ({
    type: "down",
    pointer: 1,
    touch: false,
    at,
    time: 0,
    held: none,
    scrollable: undefined,
    newEdge: "new",
    ...more,
  }) satisfies CanvasEvent;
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
const key = (
  name: Extract<CanvasEvent, { type: "key" }>["key"],
  more: { readonly time?: number; readonly card?: string; readonly held?: typeof none } = {},
) =>
  ({
    type: "key",
    key: name,
    card: more.card,
    time: more.time ?? 0,
    held: more.held ?? none,
  }) satisfies CanvasEvent;
const wheel = (dx: number, dy: number): CanvasEvent => ({
  type: "wheel",
  at: { x: 300, y: 300 },
  dx,
  dy,
  unit: "pixel",
  time: 0,
  held: none,
  scrollable: undefined,
});
const hover = (at: Point, named?: string): CanvasEvent => ({ type: "hover", at, named });
const select = (...ids: readonly string[]): CanvasEvent => ({ type: "select", ids });
const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);

const openAt = (zoom: number, of = document) =>
  run(openCanvas(of.canvas, size, { x: 0, y: 0, zoom }, of), { type: "allow", allowed: "all" });
/** At its own size, so that screen points are canvas points. */
const start = openAt(1);

const textOf = ({ editing }: CanvasState) =>
  editing === undefined ? undefined : documentText(editing.document);
const placeOf = (state: CanvasState, id: string) => {
  const rect = state.canvas.nodes.find((each) => each.id === id)?.rect;
  return rect && [rect.x, rect.y];
};
const steps = ({ editing }: CanvasState) => editing?.undos.length;

const onA = { x: 150, y: 150 };
/** The dot right of a. */
const dot = { x: 215, y: 150 };
/** In c, nearest to its bottom. */
const lowInC = { x: 650, y: 290 };
const empty = { x: 300, y: 250 };

describe("drawing an edge from a dot", () => {
  test("the dots are around the card the mouse is on, and stay on the way to them", () => {
    expect(dotsShown(start)).toEqual([]);
    const on = run(start, hover(onA));
    expect(dotsShown(on)).toEqual([
      { node: "a", side: "top", at: { x: 150, y: 85 } },
      { node: "a", side: "right", at: { x: 215, y: 150 } },
      { node: "a", side: "bottom", at: { x: 150, y: 215 } },
      { node: "a", side: "left", at: { x: 85, y: 150 } },
    ]);
    const onDot = run(on, hover({ x: 204, y: 150 }), hover(dot));
    expect(dotsShown(onDot)).toHaveLength(4);
    expect(onDot.pointed).toEqual({ on: "dot", dotsOf: "a" });
    expect(dotsShown(run(onDot, hover(empty)))).toEqual([]);
    // What rests where it was changes nothing.
    expect(run(onDot, hover({ x: 216, y: 151 }))).toBe(onDot);
  });

  test("the only card or group selected has them too, but not under another card", () => {
    expect(dotsShown(run(start, select("a"))).map(({ side }) => side)).toEqual([
      "top",
      "right",
      "bottom",
      "left",
    ]);
    expect(dotsShown(run(start, select("a", "b")))).toEqual([]);
    // Its right side lies on `half`.
    expect(dotsShown(run(start, select("g"))).map(({ side }) => side)).toEqual([
      "top",
      "bottom",
      "left",
    ]);
  });

  test("there are none on a canvas only looked at, over the limit, or too small to hold", () => {
    const allowed = (which: "less" | "none") =>
      run(start, { type: "allow", allowed: which }, select("a"), hover(onA));
    expect(dotsShown(allowed("less"))).toEqual([]);
    expect(dotsShown(allowed("none"))).toEqual([]);
    expect(dotsShown(run(openAt(0.3), select("a")))).toEqual([]);
  });

  test("to another card: the line and the side it would join on the way, one edge once let go", () => {
    const dragging = run(start, hover(onA), hover(dot), down(dot), move(lowInC));
    expect(dragging.gesture.kind).toBe("connecting");
    expect(dragging.preview).toMatchObject({
      ids: ["new"],
      rects: [],
      target: "c",
      accepted: true,
      line: { side: "bottom", path: { start: { x: 200, y: 150 }, end: { x: 650, y: 300 } } },
    });
    expect(dragging.canvas).toBe(start.canvas);
    expect(textOf(dragging)).toBe(text);

    const done = run(dragging, up(lowInC));
    expect(textOf(done)).toBe(
      text.replace(
        AB,
        `${AB},\n\t\t{"id":"new","fromNode":"a","fromSide":"right","toNode":"c","toSide":"bottom"}`,
      ),
    );
    expect(done.selected).toEqual(["new"]);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test.for<[string, Point, "top" | "right" | "bottom" | "left"]>([
    ["the top", { x: 650, y: 108 }, "top"],
    ["the right", { x: 690, y: 200 }, "right"],
    ["the left", { x: 605, y: 180 }, "left"],
    ["the bottom", { x: 640, y: 295 }, "bottom"],
  ])("joins the nearest side: %s", ([, at, side]) => {
    const done = run(start, select("a"), down(dot), up(at));
    expect(done.canvas.edges.at(-1)?.to).toEqual({ node: "c", side, arrow: true });
  });

  test("over empty canvas the line goes to the pointer, and nothing is on the canvas (extending.test.ts)", () => {
    const before = run(start, select("b"), hover(onA), hover(dot));
    const dragging = run(before, down(dot), move(empty));
    expect(dragging.preview).toMatchObject({ target: undefined, accepted: true });
    expect(dragging.preview?.line).toMatchObject({ side: undefined, path: { end: empty } });
    const off = run(dragging, up(empty));
    expect(off).toMatchObject({ selected: ["b"], gesture: { kind: "idle" } });
    expect(off.canvas).toBe(start.canvas);
  });

  test("let go on itself, or inside a group where no card is, nothing comes of it", () => {
    const from = run(start, select("a"), down(dot));
    expect(run(from, up({ x: 110, y: 190 })).canvas).toBe(start.canvas);
    expect(run(from, up({ x: 300, y: 400 })).canvas).toBe(start.canvas);
  });

  test("a group is joined at its border or its name", () => {
    const from = run(start, select("a"), down(dot));
    for (const at of [
      { x: 300, y: 304 },
      { x: 90, y: 285 },
    ]) {
      const done = run(from, up(at));
      expect(done.canvas.edges.at(-1)?.to).toEqual({ node: "g", side: "top", arrow: true });
    }
  });

  test("the canvas moved by the wheel meanwhile, it joins what is then under the pointer", () => {
    const at = { x: 550, y: 200 };
    const from = run(start, select("a"), down(dot), move(at));
    expect(from.preview?.target).toBeUndefined();
    const scrolled = run(from, wheel(100, 0));
    expect(scrolled.preview?.target).toBe("c");
    expect(run(scrolled, up(at)).canvas.edges).toHaveLength(2);
  });

  test("a click on a dot selects its card", () => {
    const done = run(start, hover(onA), hover(dot), down(dot), up({ x: 217, y: 150 }));
    expect(done.selected).toEqual(["a"]);
    expect(done.canvas).toBe(start.canvas);
  });

  test("with the card it comes from gone meanwhile, there is nothing to draw", () => {
    const other = fromOk(openDocument(`{"nodes":[${node("c", 600, 100, 100, 200)}]}`));
    const left = run(start, select("a"), down(dot), move(lowInC), {
      type: "canvas",
      canvas: other.canvas,
      document: other,
    });
    expect(left.preview).toMatchObject({ target: undefined, accepted: false });
    expect(run(left, up(lowInC)).canvas).toBe(other.canvas);
  });
});

describe("taking an end of the selected edge elsewhere", () => {
  const selected = run(start, select("ab"));

  test("its two ends can be held, those of no other", () => {
    expect(handlesShown(selected)).toEqual([
      { edge: "ab", end: "from", at: { x: 200, y: 150 } },
      { edge: "ab", end: "to", at: { x: 400, y: 150 } },
    ]);
    expect(handlesShown(start)).toEqual([]);
    expect(handlesShown(run(start, select("ab", "a")))).toEqual([]);
    expect(handlesShown(run(openAt(0.05), select("ab")))).toEqual([]);
  });

  test("the end goes to the other card, and nothing else of the edge changes", () => {
    const dragging = run(selected, down({ x: 400, y: 150 }), move(lowInC));
    expect(dragging.gesture.kind).toBe("reconnecting");
    expect(dragging.preview).toMatchObject({ ids: ["ab"], target: "c", accepted: true });
    const done = run(dragging, up(lowInC));
    expect(textOf(done)).toBe(
      text.replace('"toNode":"b","toSide":"left"', '"toNode":"c","toSide":"bottom"'),
    );
    expect(done.selected).toEqual(["ab"]);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test("its start too, and to another side of the same card", () => {
    const from = run(selected, down({ x: 200, y: 150 }), up(lowInC));
    expect(from.canvas.edges[0]?.from).toEqual({ node: "c", side: "bottom", arrow: false });
    const side = run(selected, down({ x: 400, y: 150 }), up({ x: 450, y: 195 }));
    expect(side.canvas.edges[0]?.to).toEqual({ node: "b", side: "bottom", arrow: true });
  });

  test.for<[string, readonly CanvasEvent[]]>([
    ["let go on empty canvas", [up(empty)]],
    ["let go on the card at its other end", [up(onA)]],
    ["Escape", [move(lowInC), key("escape")]],
    ["Escape with Shift held", [move(lowInC), key("escape", { held: shift })]],
    ["the window losing the focus", [move(lowInC), { type: "cancel" }]],
  ])("%s calls it off", ([, events]) => {
    const off = run(selected, down({ x: 400, y: 150 }), ...events);
    expect(off.canvas).toBe(start.canvas);
    expect(off.selected).toEqual(["ab"]);
    expect(off.gesture.kind).toBe("idle");
    expect(steps(off)).toBe(0);
  });
});

describe("selecting an edge", () => {
  test("a click near its line does, as near on the screen at every zoom", () => {
    const click = (state: CanvasState, at: Point) => run(state, down(at), up(at)).selected;
    for (const zoom of [0.2, 0.5, 1, 2]) {
      const far = openAt(zoom);
      const y = 150 * zoom;
      const x = 300 * zoom;
      expect(click(far, { x, y: y + 7 })).toEqual(["ab"]);
      expect(click(far, { x, y: y - 7 })).toEqual(["ab"]);
      expect(click(far, { x, y: y + 10 })).toEqual([]);
    }
  });

  test("along a bent line, and of two the nearest", () => {
    const bent = fromOk(
      openDocument(
        `{"nodes":[${node("a", 0, 0)},${node("b", 400, 400)}],"edges":[
        {"id":"one","fromNode":"a","fromSide":"right","toNode":"b","toSide":"top"},
        {"id":"two","fromNode":"a","fromSide":"right","toNode":"b","toSide":"left"}]}`,
      ),
    );
    const placed = openAt(1, bent);
    // Half way along each: (P + 3Q + 3R + S) / 8.
    const reach = Math.hypot(350, 350) * 0.4;
    const reach2 = Math.hypot(300, 400) * 0.4;
    const middle = { x: (100 + 3 * (100 + reach) + 3 * 450 + 450) / 8 };
    const y = (50 + 3 * 50 + 3 * (400 - reach) + 400) / 8;
    const two = { x: (100 + 3 * (100 + reach2) + 3 * (400 - reach2) + 400) / 8, y: 250 };
    expect(run(placed, down({ ...middle, y }), up({ ...middle, y })).selected).toEqual(["one"]);
    expect(run(placed, down(two), up(two)).selected).toEqual(["two"]);
  });

  test("a card lies over it, and a group under it", () => {
    const over = fromOk(
      openDocument(
        `{"nodes":[{"id":"g","type":"group","x":200,"y":-100,"width":400,"height":400},${node("a", 0, 0)},${node("b", 400, 0)},${node("mid", 250, 0)}],"edges":[{"id":"ab","fromNode":"a","toNode":"b"}]}`,
      ),
    );
    const at = (x: number) => run(openAt(1, over), down({ x, y: 50 }), up({ x, y: 50 })).selected;
    expect(at(300)).toEqual(["mid"]);
    expect(at(202)).toEqual(["ab"]);
  });

  test("a drag from it moves the canvas; Shift and a click adds it", () => {
    const on = { x: 300, y: 150 };
    const moved = run(start, down(on), up({ x: 320, y: 180 }));
    expect(moved).toMatchObject({ selected: [], view: { x: -20, y: -30 } });
    const both = run(start, select("c"), down(on, { held: shift }), up(on));
    expect(both.selected).toEqual(["c", "ab"]);
  });

  test("removing it leaves the cards; with a card of it, both go as one step", () => {
    const gone = run(start, select("ab"), key("remove"));
    expect(gone.canvas.edges).toEqual([]);
    expect(gone.canvas.nodes).toHaveLength(6);
    expect(gone.selected).toEqual([]);
    const both = run(start, select("ab", "a"), key("remove"));
    expect(both.canvas.nodes.map(({ id }) => id)).toEqual(["g", "b", "c", "in", "half"]);
    expect(both.canvas.edges).toEqual([]);
    expect(textOf(run(both, key("undo")))).toBe(text);
  });

  test("the arrows move the cards selected with it, and the canvas when it is alone", () => {
    const both = run(start, select("ab", "a"), key("right"));
    expect(placeOf(both, "a")).toEqual([120, 100]);
    const alone = run(start, select("ab"), key("right"));
    expect(alone.canvas).toBe(start.canvas);
    expect(alone.view.x).toBe(80);
  });

  test("one with the id of a card is not selected: removing it would remove the card", () => {
    const shared = fromOk(
      openDocument(
        `{"nodes":[${node("a", 0, 0)},${node("b", 400, 0)}],"edges":[{"id":"a","fromNode":"a","toNode":"b"}]}`,
      ),
    );
    const on = { x: 250, y: 50 };
    expect(run(openAt(1, shared), down(on), up(on)).selected).toEqual([]);
  });

  test("where the canvas is only looked at, none is", () => {
    const on = { x: 300, y: 150 };
    const looked = run(start, { type: "allow", allowed: "none" });
    expect(run(looked, down(on), up(on)).selected).toEqual([]);
    expect(run(looked, hover(on)).pointed).toBeUndefined();
    expect(run(start, down(on, { touch: true }), up(on)).selected).toEqual([]);
  });

  test("a mouse is told what it is on", () => {
    expect(run(start, hover({ x: 300, y: 154 })).pointed?.on).toBe("edge");
    expect(run(start, hover({ x: 300, y: 303 })).pointed?.on).toBe("group");
    expect(run(start, hover({ x: 80, y: 290 }, "g")).pointed?.on).toBe("group");
    expect(run(start, hover({ x: 300, y: 450 })).pointed).toBeUndefined();
  });
});

describe("moving a group", () => {
  const onName = { x: 70, y: 288 };

  test("by its name, with what was wholly in it at the press, as one step", () => {
    const dragging = run(start, down(onName, { named: "g" }), move({ x: 300, y: 100 }));
    expect(dragging.gesture.kind).toBe("moving");
    expect(dragging.preview?.ids).toEqual(["g", "in"]);
    expect(dragging.selected).toEqual(["g"]);
    const done = run(dragging, up({ x: 90, y: 318 }));
    expect(["g", "in", "half", "a", "b"].map((id) => placeOf(done, id))).toEqual([
      [70, 330],
      [120, 380],
      [400, 400],
      [100, 100],
      [400, 100],
    ]);
    expect(done.selected).toEqual(["g"]);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test("what it is dragged over does not come along", () => {
    const done = run(
      start,
      down(onName, { named: "g" }),
      // Over a and b, which are wholly in it there.
      move({ x: 70, y: 40 }),
      move({ x: 400, y: 60 }),
      up({ x: 70, y: 308 }),
    );
    expect([placeOf(done, "a"), placeOf(done, "b")]).toEqual([
      [100, 100],
      [400, 100],
    ]);
  });

  test("by its border", () => {
    const border = { x: 300, y: 548 };
    expect(run(start, down(border), up(border)).selected).toEqual(["g"]);
    expect(placeOf(run(start, down(border), up({ x: 310, y: 548 })), "in")).toEqual([110, 350]);
  });

  describe("from inside of it, where no card is", () => {
    const inside = { x: 300, y: 450 };
    const beside = { x: 310, y: 450 };
    const click = (time = 0, more: Parameters<typeof down>[1] = {}) => [
      down(inside, more),
      up(inside, time),
    ];
    const group = run(start, select("g"));

    test("a click selects it, and then a drag moves it with what is in it, as one step", () => {
      const clicked = run(start, ...click());
      expect(clicked.selected).toEqual(["g"]);
      const done = run(clicked, down(inside, { time: 900 }), up(beside, 900));
      expect(["g", "in", "half"].map((id) => placeOf(done, id)?.[0])).toEqual([60, 110, 400]);
      expect(done).toMatchObject({ selected: ["g"], view: { x: 0, y: 0 } });
      expect(steps(done)).toBe(1);
      expect(textOf(run(done, key("undo")))).toBe(text);
    });

    test("clicked, the arrow keys move it, and it is removed without its cards", () => {
      const clicked = run(start, ...click());
      expect(placeOf(run(clicked, key("right")), "in")).toEqual([120, 350]);
      const left = run(clicked, key("remove")).canvas.nodes;
      expect(left.map(({ id }) => id)).toEqual(["a", "b", "c", "in", "half"]);
    });

    test("selected, it moves by a drag from an edge in it as well", () => {
      const around = fromOk(
        openDocument(
          `{"nodes":[{"id":"g","type":"group","x":50,"y":50,"width":500,"height":300},${node("a", 100, 100)},${node("b", 400, 100)}],"edges":[${AB}]}`,
        ),
      );
      const on = { x: 300, y: 150 };
      const moved = run(openAt(1, around), select("g"), down(on), up({ x: 310, y: 150 }));
      expect(["g", "a", "b"].map((id) => placeOf(moved, id)?.[0])).toEqual([60, 110, 410]);
      expect(run(openAt(1, around), select("g"), down(on), up(on)).selected).toEqual(["ab"]);
    });

    test("a drag moves the view while it is not selected", () => {
      for (const state of [start, run(start, select("a"))]) {
        const dragged = run(state, down(inside), up(beside));
        expect(dragged.view.x).toBe(-10);
        expect(dragged.canvas).toBe(state.canvas);
        expect(dragged.selected).toEqual(state.selected);
      }
    });

    test("a click in it while it is selected leaves it so; one outside does not", () => {
      expect(run(group, ...click()).selected).toEqual(["g"]);
      expect(run(group, down(empty), up(empty)).selected).toEqual([]);
    });

    test("a double click adds a text card there, selected or not", () => {
      for (const state of [start, group]) {
        const twice = run(state, ...click(0), ...click(200));
        expect(twice.asks).toEqual({ addText: inside });
      }
    });

    test("Shift and a click adds it or takes it out; Shift and a drag selects an area", () => {
      const both = run(start, select("a"), ...click(0, { held: shift }));
      expect(both.selected).toEqual(["a", "g"]);
      expect(run(both, ...click(0, { held: shift })).selected).toEqual(["a"]);
      expect(run(group, down(inside, { held: shift }), move(beside)).gesture.kind).toBe(
        "selecting",
      );
    });

    test("with others selected, all of them move", () => {
      const done = run(start, select("g", "a"), down(inside), up(beside));
      expect(["g", "in", "a"].map((id) => placeOf(done, id)?.[0])).toEqual([60, 110, 110]);
      expect(done.selected).toEqual(["g", "a"]);
    });

    test("a card in it that shows more than its block still moves alone", () => {
      const at = { x: 150, y: 400 };
      const done = run(group, down(at), up({ x: 160, y: 400 }));
      expect(["g", "in"].map((id) => placeOf(done, id)?.[0])).toEqual([50, 110]);
    });

    test("a finger's tap selects it, and its drag moves the view", () => {
      expect(run(start, ...click(0, { touch: true })).selected).toEqual(["g"]);
      const dragged = run(group, down(inside, { touch: true }), up(beside));
      expect(dragged.view.x).toBe(-10);
      expect(dragged.canvas).toBe(start.canvas);
    });

    test("Escape takes it back where it was", () => {
      const off = run(group, down(inside), move(beside), key("escape"));
      expect(off).toMatchObject({ selected: ["g"], gesture: { kind: "idle" } });
      expect(off.canvas).toBe(start.canvas);
    });

    test("a click that ends what is written selects nothing else", () => {
      const written = run(start, { type: "write", card: "a", time: 0 });
      const ended = run(written, ...click());
      expect(ended).toMatchObject({ writing: undefined, selected: ["a"] });
      expect(run(ended, ...click(900)).selected).toEqual(["g"]);
      // The group being named is selected as it is, and can be dragged at once.
      const named = run(start, { type: "label", id: "g", time: 0 });
      expect(run(named, ...click())).toMatchObject({ labelling: undefined, selected: ["g"] });
      expect(placeOf(run(named, down(inside), up(beside)), "g")).toEqual([60, 300]);
      expect(run(written, down(empty), up(empty)).selected).toEqual([]);
    });

    test("a mouse is told that it holds the group only once that is selected", () => {
      expect(run(start, hover(inside)).pointed).toBeUndefined();
      expect(run(group, hover(inside)).pointed?.on).toBe("inside");
    });

    test("where nothing is edited it is empty canvas, and over the size limit it does not move", () => {
      const looked = run(start, { type: "allow", allowed: "none" });
      expect(run(looked, ...click()).selected).toEqual([]);
      const less = run(start, { type: "allow", allowed: "less" }, ...click());
      expect(less.selected).toEqual(["g"]);
      expect(run(less, down(inside), up(beside)).canvas).toBe(start.canvas);
      expect(run(less, hover(inside)).pointed).toBeUndefined();
    });

    test("of groups in one another the innermost is selected, whichever comes first in the file", () => {
      const outer = '{"id":"out","type":"group","x":0,"y":100,"width":500,"height":500}';
      const inner = '{"id":"inner","type":"group","x":50,"y":150,"width":300,"height":300}';
      for (const nodes of [`${outer},${inner}`, `${inner},${outer}`]) {
        const nested = openAt(1, fromOk(openDocument(`{"nodes":[${nodes}],"edges":[]}`)));
        const at = { x: 200, y: 300 };
        expect(run(nested, down(at), up(at)).selected).toEqual(["inner"]);
        // In the one selected, all of it is held.
        const done = run(nested, select("out"), down(at), up({ x: 210, y: 300 }));
        expect(["out", "inner"].map((id) => placeOf(done, id)?.[0])).toEqual([10, 60]);
        expect(done.selected).toEqual(["out"]);
      }
    });

    test("with cards as blocks, a drag from a card in it moves it too, and a click selects the card", () => {
      const far = openAt(0.1);
      expect(far.detail).toBe("blocks");
      const onCard = { x: 15, y: 40 };
      const to = { x: 25, y: 40 };
      const selected = run(far, select("g"));
      const done = run(selected, down(onCard), up(to));
      expect(["g", "in"].map((id) => placeOf(done, id)?.[0])).toEqual([150, 200]);
      expect(done.selected).toEqual(["g"]);
      expect(run(selected, hover(onCard)).pointed?.on).toBe("inside");
      expect(run(selected, down(onCard), up(onCard)).selected).toEqual(["in"]);
      expect(run(far, down(onCard), up(to)).canvas).toBe(start.canvas);
      // A card outside of it still moves the view.
      expect(run(selected, down({ x: 15, y: 15 }), up({ x: 25, y: 15 })).canvas).toBe(start.canvas);
    });
  });

  test("along with a selected card that is dragged, with what is in it", () => {
    const both = run(start, select("g", "a"), down({ x: 150, y: 150 }), up({ x: 160, y: 150 }));
    expect(["a", "g", "in"].map((id) => placeOf(both, id)?.[0])).toEqual([110, 60, 110]);
  });

  test("nothing moves twice, whatever is selected with it", () => {
    const all = run(start, select("g", "in", "a"));
    const done = run(all, down(onName, { named: "g" }), up({ x: 80, y: 288 }));
    expect(["g", "in", "a"].map((id) => placeOf(done, id))).toEqual([
      [60, 300],
      [110, 350],
      [110, 100],
    ]);
    expect(done.selected).toEqual(["g", "in", "a"]);
  });

  test("a group in it comes with all that is in that one", () => {
    const nested = fromOk(
      openDocument(
        `{"nodes":[{"id":"out","type":"group","x":0,"y":100,"width":500,"height":500},{"id":"inner","type":"group","x":50,"y":150,"width":300,"height":300},${node("a", 100, 200)}],"edges":[]}`,
      ),
    );
    const done = run(
      openAt(1, nested),
      down({ x: 5, y: 90 }, { named: "out" }),
      up({ x: 25, y: 90 }),
    );
    expect(["out", "inner", "a"].map((id) => placeOf(done, id))).toEqual([
      [20, 100],
      [70, 150],
      [120, 200],
    ]);
    const inner = run(
      openAt(1, nested),
      down({ x: 60, y: 140 }, { named: "inner" }),
      up({ x: 80, y: 140 }),
    );
    expect(placeOf(inner, "out")).toEqual([0, 100]);
  });

  test("the arrow keys take what is in it along, and nothing that comes to lie in it on the way", () => {
    const beside = fromOk(
      openDocument(
        `{"nodes":[{"id":"g","type":"group","x":0,"y":0,"width":200,"height":200},${node("in", 20, 20)},${node("by", 110, 50)}],"edges":[]}`,
      ),
    );
    const group = run(openAt(1, beside), select("g"));
    const once = run(group, key("right"));
    expect([placeOf(once, "in"), placeOf(once, "by")]).toEqual([
      [40, 20],
      [110, 50],
    ]);
    // Now `by` is wholly in it, but the move goes on.
    const twice = run(once, key("right", { time: 300 }), key("right", { time: 600 }));
    expect([placeOf(twice, "in"), placeOf(twice, "by")]).toEqual([
      [80, 20],
      [110, 50],
    ]);
    expect(steps(twice)).toBe(1);
    expect(placeOf(run(twice, key("right", { time: 9000 })), "by")).toEqual([130, 50]);
  });

  test("removed, what was in it stays", () => {
    const done = run(start, select("g"), key("remove"));
    expect(done.canvas.nodes.map(({ id }) => id)).toEqual(["a", "b", "c", "in", "half"]);
  });

  test("resized, what is in it stays where it is", () => {
    const done = run(start, select("g"), down({ x: 450, y: 550 }), up({ x: 480, y: 560 }));
    expect(done.canvas.nodes[0]?.rect).toEqual({ x: 50, y: 300, width: 430, height: 260 });
    expect(placeOf(done, "in")).toEqual([100, 350]);
  });
});
