// An edge (連線) let go on empty canvas (白板): what card it goes to is asked,
// and card and edge come as one step. As sequences of events; the menu and
// the panel that ask are for canvas-extending.test.tsx.
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  addingStep,
  type CanvasEvent,
  type CanvasState,
  documentText,
  dotsShown,
  edgeTo,
  extendedLine,
  newFileCard,
  openCanvas,
  openDocument,
  placeOf,
  type Point,
  stepCanvas,
} from "./index.ts";

const fromOk = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");
const node = (id: string, x: number, y: number) =>
  `{"id":"${id}","type":"text","text":"${id}","x":${x},"y":${y},"width":100,"height":100}`;
const FILE = `{
\t"nodes":[
\t\t{"id":"g","type":"group","x":600,"y":500,"width":300,"height":300,"label":"一區"},
\t\t${node("a", 400, 300)},
\t\t${node("b", 800, 50)}
\t],
\t"edges":[]
}`;
const opened = (text: string) => fromOk(openDocument(text));
const document = opened(FILE);
const allow = (allowed: CanvasState["allowed"]) => ({ type: "allow", allowed }) as const;
const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);
const start = run(
  openCanvas(document.canvas, { width: 1000, height: 900 }, { x: 0, y: 0, zoom: 1 }, document),
  allow("all"),
);

const held = { command: false, shift: false, alt: false };
const told = { pointer: 1, time: 0, held };
const down = (at: Point): CanvasEvent => ({
  ...told,
  type: "down",
  touch: false,
  at,
  scrollable: undefined,
  newEdge: "e",
});
const up = (at: Point): CanvasEvent => ({ ...told, type: "up", at });
const move = (at: Point): CanvasEvent => ({ ...told, type: "move", at, pressed: true });
const key = (name: Extract<CanvasEvent, { type: "key" }>["key"]) =>
  ({ type: "key", key: name, card: undefined, time: 0, held }) satisfies CanvasEvent;
const select = (...ids: readonly string[]): CanvasEvent => ({ type: "select", ids });
const extend = (adds: "text" | "file", settled = false): CanvasEvent => ({
  type: "extend",
  adds,
  settled,
});
const callOff: CanvasEvent = { type: "extendNot" };
const typed = (text: string): CanvasEvent => ({ type: "typed", text });
const finish: CanvasEvent = { type: "finish" };
const elsewhere = (text: string): CanvasEvent => {
  const now = opened(text);
  return { type: "canvas", canvas: now.canvas, document: now };
};

const DOTS = {
  right: { x: 515, y: 350 },
  bottom: { x: 450, y: 415 },
  left: { x: 385, y: 350 },
  top: { x: 450, y: 285 },
};
const right = { x: 600, y: 360 };
const drawn = (at: Point = right, from: keyof typeof DOTS = "right") =>
  run(start, select("a"), down(DOTS[from]), up(at));

const extended = (state: CanvasState) => state.extending ?? panic("nothing is asked");
const fileOf = ({ editing }: CanvasState) => editing && documentText(editing.document);
const steps = ({ editing }: CanvasState) => editing?.undos.length;
/** The text card chosen, as the app adds it. */
const addText = (state: CanvasState): CanvasEvent => ({
  type: "addText",
  card: { id: "n", kind: "text", text: "", color: undefined, rect: placeOf(extended(state)) },
  edge: edgeTo(extended(state), "n"),
  time: 0,
});
/** The file chosen, as the app adds it. */
const addFile = (state: CanvasState, file: string): CanvasEvent => ({
  type: "edit",
  edits: [
    {
      type: "addNode",
      node: { ...newFileCard("n", file, { x: 0, y: 0 }), rect: placeOf(extended(state)) },
    },
    { type: "addEdge", edge: edgeTo(extended(state), "n") },
  ],
  select: ["n"],
  repeated: { of: addingStep("n"), time: 0 },
});

describe("let go on empty canvas", () => {
  test("it is asked what it goes to, the line and the place of a text card shown", () => {
    const dragging = run(start, select("a"), down(DOTS.right), move(right));
    expect(dragging.preview).toMatchObject({ target: undefined, accepted: true });
    const asked = run(dragging, up(right));
    expect(asked).toMatchObject({
      gesture: { kind: "idle" },
      selected: ["a"],
      extending: { adds: "text", settled: false },
    });
    expect(placeOf(extended(asked))).toEqual({ x: 600, y: 310, width: 280, height: 100 });
    expect(extendedLine(asked)).toMatchObject({ start: { x: 500, y: 350 }, end: right });
    // Nothing of it is on the canvas yet.
    expect(asked.canvas).toBe(start.canvas);
    expect(steps(asked)).toBe(0);
    expect(dotsShown(asked)).toEqual([]);
  });

  test.for<[keyof typeof DOTS, Point, object, object]>([
    ["right", { x: 600, y: 360 }, { x: 600, y: 310 }, { x: 600, y: 160 }],
    ["left", { x: 300, y: 340 }, { x: 20, y: 290 }, { x: -100, y: 140 }],
    ["bottom", { x: 440, y: 500 }, { x: 300, y: 500 }, { x: 240, y: 500 }],
    ["top", { x: 460, y: 200 }, { x: 320, y: 100 }, { x: 260, y: -200 }],
  ])("from the %s dot, a card of either size is joined where it was let go", (row) => {
    const [from, at, text, file] = row;
    const asked = drawn(at, from);
    expect(placeOf(extended(asked))).toEqual({ ...text, width: 280, height: 100 });
    const other = run(asked, extend("file"));
    expect(placeOf(extended(other))).toEqual({ ...file, width: 400, height: 400 });
    expect(extendedLine(other)?.end).toEqual(at);
    expect(extendedLine(run(other, extend("text")))?.end).toEqual(at);
  });

  test("inside a group where no card is, too; not on its border, on the same card, or outside", () => {
    expect(drawn({ x: 750, y: 650 }).extending).toBeDefined();
    const joined = drawn({ x: 750, y: 502 });
    expect(joined.extending).toBeUndefined();
    expect(joined.canvas.edges).toHaveLength(1);
    for (const at of [
      { x: 420, y: 380 },
      { x: 1200, y: 400 },
      { x: 517, y: 351 },
    ]) {
      expect(drawn(at).extending).toBeUndefined();
      expect(drawn(at).canvas).toBe(start.canvas);
    }
  });
});

describe("a text card", () => {
  test("is written in, joined on screen, and in the file once something is typed: one step", () => {
    const asked = drawn();
    const added = run(asked, addText(asked));
    expect(added).toMatchObject({ extending: undefined, writing: { isNew: true } });
    expect(added.shown.edges).toEqual([
      expect.objectContaining({ id: "e", to: { node: "n", side: "left", arrow: true } }),
    ]);
    expect(fileOf(added)).toBe(FILE);
    const done = run(added, typed("字"), typed("字二"), finish);
    expect(done.canvas.nodes.at(-1)).toMatchObject({ id: "n", text: "字二" });
    expect(done.canvas.edges).toEqual([
      {
        id: "e",
        from: { node: "a", side: "right", arrow: false },
        to: { node: "n", side: "left", arrow: true },
        color: undefined,
        label: "",
      },
    ]);
    expect(steps(done)).toBe(1);
    const back = run(done, key("undo"));
    expect(fileOf(back)).toBe(FILE);
    expect(fileOf(run(back, key("redo")))).toBe(fileOf(done));
  });

  test.for([[], ["字", ""], ["字", "  "]])("left blank after %j, neither stays", (texts) => {
    const asked = drawn();
    const done = run(asked, addText(asked), ...texts.map(typed), finish);
    expect(fileOf(done)).toBe(FILE);
    expect(done.shown.edges).toEqual([]);
    expect(steps(done)).toBe(0);
  });

  test("with the card it comes from gone before anything is typed, the text is kept", () => {
    const asked = drawn();
    const alone = `{"nodes":[${node("b", 800, 50)}]}`;
    const done = run(asked, addText(asked), elsewhere(alone), typed("字"), finish);
    expect(done.canvas.nodes.at(-1)).toMatchObject({ id: "n", text: "字" });
    expect(done.canvas.edges).toEqual([]);
  });
});

describe("a file", () => {
  test("is added and joined as one step", () => {
    const asked = run(drawn(), extend("file", true));
    const done = run(asked, addFile(asked, "茶.md"));
    expect(done).toMatchObject({ extending: undefined, selected: ["n"] });
    expect(done.canvas.edges.at(-1)?.to).toEqual({ node: "n", side: "left", arrow: true });
    expect(steps(done)).toBe(1);
    const back = run(done, key("undo"));
    expect(fileOf(back)).toBe(FILE);
    expect(fileOf(run(back, key("redo")))).toBe(fileOf(done));
  });

  test("an image made smaller keeps the point it is joined at, in that step", () => {
    const asked = run(drawn(), extend("file", true));
    const size = { width: 300, height: 200 };
    const done = run(asked, addFile(asked, "杯.png"), { type: "sized", card: "n", size });
    expect(done.canvas.nodes.at(-1)?.rect).toEqual({ x: 600, y: 260, ...size });
    expect(fileOf(run(done, key("undo")))).toBe(FILE);
  });
});

describe("called off", () => {
  test.for<[string, readonly CanvasEvent[]]>([
    ["by the menu", [callOff]],
    ["by Esc", [key("escape")]],
    ["by the panel", [extend("file", true), callOff]],
    ["by a press elsewhere", [down({ x: 200, y: 700 })]],
    ["by something else being done", [finish]],
    ["over the size limit", [allow("less")]],
    ["only looked at", [allow("none")]],
    ["the card it comes from gone", [elsewhere(`{"nodes":[${node("b", 800, 50)}]}`)]],
  ])("%s, nothing is added", ([, events]) => {
    const off = run(drawn(), ...events);
    expect(off.extending).toBeUndefined();
    expect(off.canvas.edges).toEqual([]);
    expect(steps(off)).toBe(0);
  });

  test("Esc leaves selected what was", () => {
    expect(run(drawn(), key("escape")).selected).toEqual(["a"]);
  });

  test("not by the view moving, the window left, or a change elsewhere to another card", () => {
    const goes = run(
      drawn(),
      { ...told, type: "wheel", at: right, dx: 9, dy: 9, unit: "pixel", scrollable: undefined },
      { type: "cancel" },
      { type: "hover", at: right },
      elsewhere(FILE.replace('"text":"b"', '"text":"c"')),
    );
    expect(extendedLine(goes)?.end).toEqual(right);
  });
});
