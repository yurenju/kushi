// What is done to what is selected by a button, a menu or a key: connecting,
// grouping, colours and arrows, and writing the text of an edge (連線) or the
// name of a group (群組). Told by the bytes of the file.
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  arrowing,
  arrowsIn,
  type CanvasEdit,
  type CanvasEvent,
  type CanvasState,
  coloring,
  colorsOf,
  connection,
  documentText,
  groupAround,
  labellingStep,
  newGroup,
  openCanvas,
  openDocument,
  reconnection,
  stepCanvas,
} from "./index.ts";

const fromOk = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");

const EDGE = '{ "id":"ab", "fromNode":"a", "toNode":"b", "x-kept":[1, 2] }';
const text = `{
  "nodes": [
    { "id":"g", "type":"group", "x":-500, "y":0, "width":300, "height":300, "label":"一區", "color":"3" },
    { "id":"a", "type":"text", "text":"甲", "x":0, "y":0, "width":100, "height":100, "color":"#AbCdEf" },
    { "id":"b", "type":"text", "text":"乙", "x":300, "y":20, "width":100, "height":100 },
    { "id":"c", "type":"text", "text":"丙", "x":0, "y":400, "width":100, "height":100 }
  ],
  "edges": [
    ${EDGE},
    { "id":"bc", "fromNode":"b", "fromEnd":"arrow", "toNode":"c", "toEnd":"none", "label":"接著" }
  ]
}`;
const document = fromOk(openDocument(text));
const { canvas } = document;

const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);
const start = run(
  openCanvas(canvas, { width: 800, height: 600 }, { x: -200, y: -100, zoom: 1 }, document),
  { type: "allow", allowed: "all" },
);
const textOf = ({ editing }: CanvasState) =>
  editing === undefined ? undefined : documentText(editing.document);
const after = (edits: readonly CanvasEdit[]) => textOf(run(start, { type: "edit", edits }));
const key = (name: Extract<CanvasEvent, { type: "key" }>["key"], card?: string): CanvasEvent => ({
  type: "key",
  key: name,
  card,
  time: 0,
  held: { command: false, shift: false, alt: false },
});
const steps = ({ editing }: CanvasState) => editing?.undos.length;

describe("connecting two cards", () => {
  test("goes from the first selected to the second, on the sides facing each other", () => {
    const edge = connection(canvas, ["b", "a"], "new") ?? panic("nothing to connect");
    expect(after([{ type: "addEdge", edge }])).toBe(
      text.replace(
        '"label":"接著" }',
        '"label":"接著" },\n    { "id":"new", "fromNode":"b", "fromSide":"left", "toNode":"a", "toSide":"right" }',
      ),
    );
  });

  test("takes exactly two cards or groups", () => {
    expect(connection(canvas, ["a", "g"], "new")).toBeDefined();
    for (const ids of [["a"], ["a", "b", "c"], ["a", "b", "ab"], ["a", "ab"]]) {
      expect(connection(canvas, ids, "new")).toBeUndefined();
    }
  });
});

describe("taking an end elsewhere without a drag", () => {
  test("to the card selected with the edge", () => {
    const edit = reconnection(canvas, ["ab", "c"], "to") ?? panic("nothing to do");
    expect(after([edit])).toBe(
      text.replace(
        EDGE,
        '{ "id":"ab", "fromNode":"a", "toNode":"c", "x-kept":[1, 2], "toSide":"top" }',
      ),
    );
    expect(reconnection(canvas, ["c", "ab"], "from")).toMatchObject({
      to: { from: { node: "c", arrow: false } },
    });
  });

  test("is not there for one it is at already, nor for any other number", () => {
    for (const ids of [["ab", "a"], ["ab", "b"], ["ab"], ["ab", "bc"], ["ab", "c", "g"]]) {
      expect(reconnection(canvas, ids, "to")).toBeUndefined();
    }
  });
});

describe("groups", () => {
  test("around what is selected, with room, under all of it", () => {
    const group = groupAround(canvas, ["a", "b", "ab"], "new") ?? panic("nothing to group");
    expect(group.rect).toEqual({ x: -40, y: -40, width: 480, height: 200 });
    expect(after([{ type: "addNode", node: group }])).toBe(
      text.replace(
        '    { "id":"g"',
        '    { "id":"new", "type":"group", "x":-40, "y":-40, "width":480, "height":200 },\n    { "id":"g"',
      ),
    );
    expect(groupAround(canvas, ["a", "ab"], "new")).toBeUndefined();
  });

  test("a new one lies around the point, aside of one that is there already", () => {
    expect(newGroup("new", { x: 0, y: 0 }, canvas).rect).toEqual({
      x: -300,
      y: -200,
      width: 600,
      height: 400,
    });
    const { nodes } = canvas;
    const there = { nodes: [...nodes, newGroup("one", { x: 0, y: 0 }, canvas)], edges: [] };
    expect(newGroup("new", { x: 0, y: 0 }, there).rect).toMatchObject({ x: -280, y: -180 });
  });
});

describe("colours", () => {
  test("of cards, edges and groups at once, one step; another is written over the hex", () => {
    const done = run(start, { type: "edit", edits: coloring(canvas, ["a", "ab", "g"], "5") });
    expect(textOf(done)).toBe(
      text
        .replace('"color":"3"', '"color":"5"')
        .replace('"color":"#AbCdEf"', '"color":"5"')
        .replace('"x-kept":[1, 2] }', '"x-kept":[1, 2], "color":"5" }'),
    );
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
  });

  test("none takes the field away; the hex there is already stays as it is spelled", () => {
    expect(after(coloring(canvas, ["g"], undefined))).toBe(text.replace(', "color":"3"', ""));
    expect(after(coloring(canvas, ["a"], "#abcdef"))).toBe(text);
    expect(after(coloring(canvas, ["b"], undefined))).toBe(text);
  });

  test("those of what is selected, each once", () => {
    expect(colorsOf(canvas, ["g"])).toEqual(["3"]);
    expect(colorsOf(canvas, ["a", "b", "ab"])).toEqual(["#abcdef", undefined]);
    expect(colorsOf(canvas, ["b", "ab"])).toEqual([undefined]);
  });
});

describe("arrows", () => {
  test("only what is not the default is written, and the rest stays", () => {
    expect(after(arrowing(canvas, ["ab"], "none"))).toBe(
      text.replace('"x-kept":[1, 2] }', '"x-kept":[1, 2], "toEnd":"none" }'),
    );
    expect(after(arrowing(canvas, ["ab"], "both"))).toBe(
      text.replace('"x-kept":[1, 2] }', '"x-kept":[1, 2], "fromEnd":"arrow" }'),
    );
    expect(after(arrowing(canvas, ["ab"], "one"))).toBe(text);
    const none = run(start, { type: "edit", edits: arrowing(canvas, ["ab"], "none") });
    const back = run(none, { type: "edit", edits: arrowing(none.canvas, ["ab"], "one") });
    expect(textOf(back)).toBe(text);
  });

  test("one at the start alone is one way already; both adds the other", () => {
    expect(after(arrowing(canvas, ["bc"], "one"))).toBe(text);
    expect(after(arrowing(canvas, ["bc"], "both"))).toBe(text.replace(', "toEnd":"none"', ""));
  });

  test("those of the edges selected, while only edges are", () => {
    expect(arrowsIn(canvas, ["ab"])).toBe("one");
    expect(arrowsIn(canvas, ["ab", "bc"])).toBe("one");
    expect(arrowsIn(canvas, ["ab", "a"])).toBeUndefined();
    expect(arrowsIn(canvas, ["a"])).toBeUndefined();
  });
});

describe("writing a label", () => {
  const label = (id: string): CanvasEvent => ({ type: "label", id, time: 0 });
  const typed = (value: string): CanvasEvent => ({ type: "labelled", text: value });
  const finish: CanvasEvent = { type: "finish" };

  test("what is typed is on the edge at once, and all of it is one step", () => {
    const writing = run(start, label("ab"), typed("因"), typed("因為"));
    expect(writing.labelling).toMatchObject({ id: "ab", text: "因為" });
    expect(writing.selected).toEqual(["ab"]);
    expect(textOf(writing)).toBe(text.replace("[1, 2] }", '[1, 2], "label":"因為" }'));
    const done = run(writing, finish);
    expect(done.labelling).toBeUndefined();
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")))).toBe(text);
    // Written again right after, it is another step.
    expect(steps(run(done, label("ab"), typed("所以"), finish))).toBe(2);
  });

  test("emptied, the field is gone; as it was before, there is no step", () => {
    expect(textOf(run(start, label("bc"), typed("  "), finish))).toBe(
      text.replace(', "label":"接著"', ""),
    );
    const same = run(start, label("g"), typed("一"), typed("一區"), finish);
    expect(textOf(same)).toBe(text);
    expect(steps(same)).toBe(0);
    expect(steps(run(start, label("ab"), typed("字"), typed(" "), finish))).toBe(0);
  });

  test("a group just added is named in the step that added it", () => {
    const node = newGroup("new", { x: 0, y: 0 }, canvas);
    const added = run(
      start,
      {
        type: "edit",
        edits: [{ type: "addNode", node }],
        select: ["new"],
        repeated: { of: labellingStep("new"), time: 0 },
      },
      label("new"),
    );
    const named = run(added, typed("新的一區"), finish);
    expect(steps(named)).toBe(1);
    expect(named.canvas.nodes.find(({ id }) => id === "new")).toMatchObject({ label: "新的一區" });
    expect(textOf(run(named, key("undo")))).toBe(text);
    // Left with no name it stays, and is a step.
    const unnamed = run(added, typed("字"), typed(""), finish);
    expect(steps(unnamed)).toBe(1);
    expect(unnamed.canvas.nodes).toHaveLength(5);
  });

  test("a press, Escape, a key of a command or the canvas not to be edited any more end it, with what was typed", () => {
    const writing = run(start, label("ab"), typed("因為"));
    const ends: readonly CanvasEvent[] = [
      key("escape"),
      key("selectAll"),
      { type: "select", ids: [] },
      { type: "allow", allowed: "none" },
      {
        type: "down",
        pointer: 1,
        touch: false,
        at: { x: 600, y: 500 },
        time: 0,
        held: { command: false, shift: false, alt: false },
        scrollable: undefined,
      },
    ];
    for (const end of ends) {
      const done = run(writing, end);
      expect(done.labelling).toBeUndefined();
      expect(textOf(done)).toContain('"label":"因為"');
    }
  });

  test("a double click asks for it, on a line or a name; so does Enter with it alone selected", () => {
    const press = (at: { x: number; y: number }, named?: string): readonly CanvasEvent[] => {
      const held = { command: false, shift: false, alt: false };
      return [
        { type: "down", pointer: 1, touch: false, at, time: 0, held, scrollable: undefined, named },
        { type: "up", pointer: 1, at, time: 0, held },
      ];
    };
    const line = { x: 400, y: 160 };
    expect(run(start, ...press(line), ...press(line)).asks).toEqual({ label: "ab" });
    const name = { x: 20, y: 90 };
    expect(run(start, ...press(name, "g"), ...press(name, "g")).asks).toEqual({ label: "g" });
    expect(run(start, { type: "select", ids: ["ab"] }, key("open")).asks).toEqual({ label: "ab" });
    expect(run(start, key("open", "g")).asks).toEqual({ label: "g" });
    expect(run(start, key("open", "a")).asks).toEqual({ open: "a" });
    const less = run(start, { type: "allow", allowed: "less" });
    expect(run(less, key("open", "g")).asks).toBeUndefined();
  });

  test("changed elsewhere, it goes on with what is there now; gone, it is over", () => {
    const writing = run(start, label("bc"), typed("接著是"));
    const read = (by: string): CanvasEvent => {
      const other = fromOk(openDocument(by));
      return { type: "canvas", canvas: other.canvas, document: other };
    };
    const saved = textOf(writing) ?? "";
    const other = run(writing, read(saved.replace("甲", "別的")), typed("接著是這"), finish);
    expect(steps(other)).toBe(1);
    const changed = run(writing, read(saved.replace("接著是", "後來")));
    expect(changed.labelling).toMatchObject({ text: "後來", before: "後來" });
    const gone = run(writing, read(saved.replace('"id":"bc"', '"id":"other"')));
    expect(gone.labelling).toBeUndefined();
  });

  test("too far out to read, the canvas goes there first", () => {
    const far = run(
      openCanvas(canvas, { width: 800, height: 600 }, { x: 0, y: 0, zoom: 0.1 }, document),
      { type: "allow", allowed: "all" },
      label("ab"),
    );
    expect(far.flight?.to.zoom).toBe(0.6);
    expect(run(far, { type: "tick", time: Infinity }).labelling?.id).toBe("ab");
  });
});
