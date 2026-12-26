import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import {
  type CanvasEvent,
  type CanvasMove,
  type CanvasState,
  documentText,
  newTextCard,
  openCanvas,
  openDocument,
  type Point,
  stepCanvas,
} from "./index.ts";

// Writing in a text card (文字卡片): what each event comes to, and to its file.

const FILE = `{
\t"nodes":[
\t\t{"id":"a","type":"text","text":"\\u7532","x":100,"y":100,"width":100,"height":100,"new":1},
\t\t{"id":"b","type":"text","text":"乙","x":300,"y":100,"width":100,"height":100},
\t\t{"id":"f","type":"file","file":"茶.md","x":500,"y":100,"width":100,"height":100}
\t],
\t"edges":[]
}`;
const value = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("no canvas");
const opened = (text: string) => value(openDocument(text));
const size = { width: 800, height: 600 };
const document = opened(FILE);
const allow = (allowed: CanvasState["allowed"]) => ({ type: "allow", allowed }) as const;
const at = (zoom: number) =>
  stepCanvas(openCanvas(document.canvas, size, { x: 0, y: 0, zoom }, document), allow("all"));
const start = at(1);

const none = { command: false, shift: false, alt: false };
const run = (state: CanvasState, ...events: readonly CanvasEvent[]) =>
  events.reduce(stepCanvas, state);
const write = (card: string) => ({ type: "write", card, time: 0 }) satisfies CanvasEvent;
const typed = (text: string) => ({ type: "typed", text }) satisfies CanvasEvent;
const finish = { type: "finish" } satisfies CanvasEvent;
const key = (name: Extract<CanvasEvent, { type: "key" }>["key"]) =>
  ({ type: "key", key: name, card: undefined, time: 0, held: none }) satisfies CanvasEvent;
const add = {
  type: "addText",
  card: newTextCard("n", { x: 400, y: 400 }, document.canvas),
  time: 0,
} as const;
const click = (
  point: Point,
  time: number,
  {
    box,
    shift = false,
    to = point,
  }: { box?: { card: string; line: number }; shift?: boolean; to?: Point } = {},
): readonly CanvasEvent[] => {
  const told = { pointer: 1, time, held: { ...none, shift } };
  return [
    { ...told, type: "down", at: point, touch: false, scrollable: undefined, box },
    { ...told, type: "up", at: to },
  ];
};
const elsewhere = (text: string): CanvasEvent => {
  const now = opened(text);
  return { type: "canvas", canvas: now.canvas, document: now };
};

const fileOf = ({ editing }: CanvasState) =>
  editing === undefined ? undefined : documentText(editing.document);
const steps = ({ editing }: CanvasState) => editing?.undos.length;
const textOf = ({ shown }: CanvasState, id: string) => {
  const node = shown.nodes.find((each) => each.id === id);
  return node?.kind === "text" ? node.text : undefined;
};

describe("a card there is", () => {
  test("is written in, selected, and all that is typed is one step to undo", () => {
    const writing = run(start, write("a"));
    expect(writing.writing).toMatchObject({ card: { id: "a" }, isNew: false, text: "甲" });
    expect(writing.selected).toEqual(["a"]);
    expect(steps(writing)).toBe(0);
    const during = run(writing, typed("甲一"), typed("甲一二"), typed("一二"));
    expect(fileOf(during)).toBe(FILE.replace("\\u7532", "一二"));
    const done = run(during, finish);
    expect(done.writing).toBeUndefined();
    expect(done.selected).toEqual(["a"]);
    expect(steps(done)).toBe(1);
    const back = run(done, key("undo"));
    expect(fileOf(back)).toBe(FILE);
    expect(textOf(run(back, key("redo")), "a")).toBe("一二");
  });

  test("two times of writing in it are two steps", () => {
    const done = run(start, write("a"), typed("一"), finish, write("a"), typed("二"), finish);
    expect(steps(done)).toBe(2);
    expect(textOf(run(done, key("undo")), "a")).toBe("一");
  });

  test("changed back to what it was, there is nothing to undo, and no byte is another", () => {
    const done = run(start, write("a"), typed("一"), typed("甲"), finish);
    expect(steps(done)).toBe(0);
    expect(fileOf(done)).toBe(FILE);
  });

  test("emptied, it stays", () => {
    const done = run(start, write("b"), typed(""), finish);
    expect(textOf(done, "b")).toBe("");
    expect(steps(done)).toBe(1);
  });

  test("a card that is no text, or not there, is not written in", () => {
    expect(run(start, write("f"))).toBe(start);
    expect(run(start, write("gone"))).toBe(start);
  });
});

describe("a new card", () => {
  test("is only on screen until something is typed, then in the file, as one step", () => {
    const added = run(start, add);
    expect(added.writing).toMatchObject({ card: { id: "n" }, isNew: true, text: "" });
    expect(added.selected).toEqual(["n"]);
    expect(added.shown.nodes.at(-1)).toMatchObject({
      id: "n",
      rect: { x: 260, y: 350, width: 280, height: 100 },
    });
    expect(added.canvas).toBe(start.canvas);
    expect(fileOf(added)).toBe(FILE);
    const done = run(added, typed("字"), typed("字二"), finish);
    expect(fileOf(done)).toBe(
      FILE.replace(
        `"height":100}\n\t]`,
        `"height":100},\n\t\t{"id":"n","type":"text","text":"字二","x":260,"y":350,"width":280,"height":100}\n\t]`,
      ),
    );
    expect(done.shown).toBe(done.canvas);
    expect(done.selected).toEqual(["n"]);
    expect(steps(done)).toBe(1);
    expect(fileOf(run(done, key("undo")))).toBe(FILE);
  });

  test.for(["", "  \n"])("with %j written in it is not kept", (text) => {
    const done = run(start, add, typed("字"), typed(text), finish);
    expect(done.shown).toBe(done.canvas);
    expect(done.selected).toEqual([]);
    expect(fileOf(done)).toBe(FILE);
    expect(steps(done)).toBe(0);
    expect(steps(run(start, add, finish))).toBe(0);
  });

  test("emptied and written in again it stays the one written in", () => {
    const again = run(start, add, typed("字"), typed(""), typed("二"));
    expect(again.selected).toEqual(["n"]);
    expect(textOf(run(again, finish), "n")).toBe("二");
    expect(steps(run(again, finish))).toBe(1);
  });

  test("the canvas moving under one not yet in the file does not draw it all anew", () => {
    const added = run(start, add);
    const moved = run(added, { type: "resize", size: { width: 700, height: 600 } });
    const wheel = {
      type: "wheel",
      at: { x: 0, y: 0 },
      dx: 0,
      dy: 30,
      unit: "pixel",
      scrollable: undefined,
      time: 0,
      held: none,
    } as const;
    expect(run(moved, wheel).shown).toBe(added.shown);
  });

  test("a double click on empty canvas asks for one there; not on a card, nor far apart, nor late", () => {
    const empty = { x: 400, y: 400 };
    const asked = run(at(2), ...click({ x: 100, y: 500 }, 0), ...click({ x: 102, y: 500 }, 300));
    expect(asked.asks).toEqual({ addText: { x: 51, y: 250 } });
    expect(run(start, ...click(empty, 0), ...click({ x: 450, y: 400 }, 300)).asks).toBeUndefined();
    expect(run(start, ...click(empty, 0), ...click(empty, 600)).asks).toBeUndefined();
    const card = { x: 150, y: 150 };
    expect(run(start, ...click(empty, 0), ...click(card, 300)).asks).toBeUndefined();
    expect(run(start, ...click(card, 0), ...click(card, 300)).asks).toEqual({ open: "a" });
  });

  test.for(["none", "less"] as const)("none is made where %s may be done", (allowed) => {
    const before = run(start, allow(allowed));
    expect(run(before, add)).toBe(before);
    const empty = { x: 400, y: 400 };
    expect(run(before, ...click(empty, 0), ...click(empty, 300)).asks).toBeUndefined();
  });
});

describe("what goes on meanwhile", () => {
  const writing = run(start, write("a"), typed("一"));

  test("moving and zooming the canvas goes on with it; a press on the canvas, Esc and undoing end it", () => {
    for (const event of [key("zoomIn"), key("fit"), { type: "resize", size } as const]) {
      expect(run(writing, event).writing).toBeDefined();
    }
    expect(run(writing, key("escape"))).toMatchObject({ writing: undefined, selected: ["a"] });
    expect(run(writing, ...click({ x: 400, y: 400 }, 0)).writing).toBeUndefined();
    const undone = run(writing, key("undo"));
    expect(undone.writing).toBeUndefined();
    expect(fileOf(undone)).toBe(FILE);
  });

  test("the wheel over it scrolls it also where the others show no content", () => {
    const far = run(at(0.3), write("a"));
    // It is on its way to where it can be read.
    expect(far.flight?.to.zoom).toBeCloseTo(0.6);
    const wheel = (scrollable: string) =>
      ({
        type: "wheel",
        at: { x: 0, y: 0 },
        dx: 0,
        dy: 30,
        unit: "pixel",
        scrollable,
        time: 0,
        held: none,
      }) as const;
    expect(run(far, wheel("a")).asks).toEqual({ scroll: "a" });
    expect(run(far, wheel("b")).asks).toBeUndefined();
  });

  test("another card changed elsewhere leaves it one step, which takes back only its own", () => {
    const now = fileOf(writing)?.replace('"x":300', '"x":350') ?? "";
    const done = run(writing, elsewhere(now), typed("一二"), finish);
    expect(steps(done)).toBe(1);
    expect(textOf(done, "a")).toBe("一二");
    const back = run(done, key("undo"));
    expect(textOf(back, "a")).toBe("甲");
    expect(fileOf(back)).toContain('"x":350');
  });

  test("the card itself changed elsewhere is as it is there, and undoing does not write over that", () => {
    const now = fileOf(writing)?.replace('"一"', '"別處"') ?? "";
    const changed = run(writing, elsewhere(now));
    expect(changed.writing).toMatchObject({ text: "別處" });
    const done = run(changed, typed("別處二"), finish);
    expect(textOf(run(done, key("undo")), "a")).toBe("別處");
    expect(textOf(run(changed, typed("二"), typed("別處"), finish), "a")).toBe("別處");
  });

  test("the card gone elsewhere, or all of the canvas, ends it; one not yet in the file goes on", () => {
    const gone = `{"nodes":[],"edges":[]}`;
    expect(run(writing, elsewhere(gone)).writing).toBeUndefined();
    expect(run(writing, { type: "canvas", canvas: start.canvas }).writing).toBeUndefined();
    const added = run(start, add, elsewhere(gone));
    expect(added.shown.nodes.map(({ id }) => id)).toEqual(["n"]);
    expect(textOf(run(added, typed("字"), finish), "n")).toBe("字");
  });

  test("a new card changed elsewhere, then emptied, stays as any other does", () => {
    const added = run(start, add, typed("字"));
    const now = fileOf(added)?.replace('"字"', '"別處"') ?? "";
    const done = run(added, elsewhere(now), typed(""), finish);
    expect(textOf(done, "n")).toBe("");
    expect(textOf(run(done, key("undo")), "n")).toBe("別處");
  });

  test("a new card moved elsewhere, then emptied, is not kept; written in again, it is where it was moved", () => {
    const added = run(start, add, typed("字"));
    const now = fileOf(added)?.replace('"x":260', '"x":500') ?? "";
    const emptied = run(added, elsewhere(now), typed(""));
    expect(fileOf(emptied)).toBe(FILE);
    expect(emptied.shown.nodes.at(-1)).toMatchObject({ id: "n", text: "", rect: { x: 500 } });
    const done = run(emptied, finish);
    expect(done.canvas.nodes.map(({ id }) => id)).toEqual(["a", "b", "f"]);
    expect(done.selected).toEqual([]);
    const back = run(done, key("undo"));
    expect(back.asks).toBeUndefined();
    expect(fileOf(back)).toBe(now);
    const again = run(emptied, typed("二"), finish);
    expect(again.canvas.nodes.at(-1)).toMatchObject({ id: "n", text: "二", rect: { x: 500 } });
  });

  const move: CanvasMove = {
    fileTo: (file) => (file === "茶.md" ? "新/茶.md" : undefined),
    linksIn: (text) =>
      Array.from(text.matchAll(/(?<=\[\[)茶(?=\]\])/g), ({ index }) => ({
        from: index,
        to: index + 1,
        text: "新/茶",
      })),
  };

  test("a file it links to moved, the text goes on with the link to where it is, as one step", () => {
    const linked = run(writing, typed("喝 [[茶]]"), { type: "filesMoved", move });
    expect(linked.writing?.text).toBe("喝 [[新/茶]]");
    expect(textOf(linked, "a")).toBe("喝 [[新/茶]]");
    const done = run(linked, typed("喝 [[新/茶]] 吧"), finish);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")), "a")).not.toContain("茶");
  });

  test("written back to what it was, the links in that moved too, it is no step", () => {
    const text = FILE.replace("\\u7532", "[[茶]]");
    const linked = opened(text);
    const open = stepCanvas(
      openCanvas(linked.canvas, size, { x: 0, y: 0, zoom: 1 }, linked),
      allow("all"),
    );
    const changed = run(open, write("a"), typed("[[茶]]!"), { type: "filesMoved", move });
    const done = run(changed, typed("[[新/茶]]"), finish);
    expect(steps(done)).toBe(0);
    expect(fileOf(done)).toBe(text.replace("[[茶]]", "[[新/茶]]").replace("茶.md", "新/茶.md"));
  });

  test("with the canvas read again since, only what is undone follows", () => {
    const gone = run(start, { type: "edit", edits: [{ type: "removeNode", id: "f" }] });
    const after = run(gone, { type: "filesMoved", move, stepsOnly: true });
    expect(after.canvas).toBe(gone.canvas);
    expect(fileOf(run(after, key("undo")))).toBe(FILE.replace("茶.md", "新/茶.md"));
  });

  test("a file moved leaves it one step", () => {
    const done = run(writing, { type: "filesMoved", move }, typed("一二"), finish);
    expect(steps(done)).toBe(1);
    const back = run(done, key("undo"));
    expect(fileOf(back)).toBe(FILE.replace("茶.md", "新/茶.md"));
  });

  test("the file coming to be too large goes on with it, and it can be cut down later too", () => {
    const large = run(writing, allow("less"));
    expect(textOf(run(large, typed("二")), "a")).toBe("二");
    expect(run(large, finish, write("b")).writing).toMatchObject({ card: { id: "b" } });
    expect(run(large, allow("none")).writing).toBeUndefined();
  });

  test("nothing can be undone of before a copy was made, but what is typed after can", () => {
    const done = run(writing, { type: "forgetSteps" }, typed("一二"), finish);
    expect(steps(done)).toBe(1);
    expect(textOf(run(done, key("undo")), "a")).toBe("一");
  });
});

describe("a box in a card", () => {
  const box = { card: "a", line: 2 };
  const onA = { x: 150, y: 150 };

  test("is ticked by a click, which selects and opens nothing", () => {
    const once = run(start, ...click(onA, 0, { box }));
    expect(once.asks).toEqual({ tick: box });
    expect(once.selected).toEqual([]);
    const twice = run(once, ...click(onA, 100, { box }));
    expect(twice.asks).toEqual({ tick: box });
  });

  test("dragged from, the card moves and nothing is ticked", () => {
    const done = run(start, ...click(onA, 0, { box, to: { x: 200, y: 150 } }));
    expect(done.asks).toBeUndefined();
    expect(fileOf(done)).toContain('"x":150');
  });

  test("with Shift it selects, and where nothing may be edited it does nothing of its own", () => {
    const shifted = run(start, ...click(onA, 0, { box, shift: true }));
    expect(shifted).toMatchObject({ asks: undefined, selected: ["a"] });
    const only = run(start, allow("none"), ...click(onA, 0, { box }));
    expect(only).toMatchObject({ asks: undefined, selected: ["a"] });
  });
});

test("however it is written and undone, undoing all of it leaves every byte as it was", () => {
  const text = fc.constantFrom("", " ", "字", "- [ ] 事", "a\nb");
  const event = fc.oneof<fc.Arbitrary<CanvasEvent>[]>(
    text.map(typed),
    fc.constantFrom<CanvasEvent>(write("a"), write("b"), finish, key("undo"), key("escape")),
    fc.integer({ min: 0, max: 99 }).map((id) => ({
      type: "addText",
      card: newTextCard(`n${id}`, { x: 400, y: 400 }, document.canvas),
      time: 0,
    })),
  );
  fc.assert(
    fc.property(fc.array(event, { maxLength: 30 }), (events) => {
      const done = run(start, ...events, finish);
      expect(done.shown).toBe(done.canvas);
      expect(
        done.canvas.nodes.filter((n) => n.id.startsWith("n") && textOf(done, n.id)?.trim() === ""),
      ).toEqual([]);
      const back = run(done, ...Array.from({ length: 31 }, () => key("undo")));
      expect(fileOf(back)).toBe(FILE);
    }),
  );
});

test("a new card is not put right over one of the same size, but a little aside", () => {
  const first = newTextCard("n1", { x: 400, y: 400 }, document.canvas);
  expect(first.rect).toEqual({ x: 260, y: 350, width: 280, height: 100 });
  const { canvas } = run(start, { type: "addText", card: first, time: 0 }, typed("字"), finish);
  expect(newTextCard("n2", { x: 400, y: 400 }, canvas).rect).toMatchObject({ x: 280, y: 370 });
});
