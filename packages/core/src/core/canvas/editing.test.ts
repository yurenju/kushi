import { describe, expect, test } from "vitest";
import { panic, type Result } from "../../lib/result/index.ts";
import { documentText, openDocument } from "./canvas-document.ts";
import {
  type CanvasEditing,
  changedElsewhere,
  edited,
  filesGoneFrom,
  filesMovedIn,
  startEditing,
  stepped,
} from "./editing.ts";
import type { CanvasEdit, CanvasMove } from "./index.ts";

const FILE = `{
\t"nodes":[
\t\t{"id":"a","type":"file","file":"想法.md","x":0,"y":0,"width":100,"height":100,"new":1},
\t\t{"id":"b","type":"text","text":"乙","x":200,"y":0,"width":100,"height":100}
\t]
}`;

const value = <T>(result: Result<T, unknown>): T =>
  result._tag === "Ok" ? result.value : panic("it does not fit");
const opened = (text: string) => value(openDocument(text));
const start = startEditing(opened(FILE));
const text = ({ document }: CanvasEditing) => documentText(document);

const move = (id: string, x: number): CanvasEdit => ({
  type: "changeNode",
  id,
  to: { rect: { x, y: 0, width: 100, height: 100 } },
});
const xOf = ({ document }: CanvasEditing, id: string) =>
  document.canvas.nodes.find((node) => node.id === id)?.rect.x;

describe("steps", () => {
  test("each change is undone by itself, and done again", () => {
    const once = value(edited(start, [move("a", 10)]));
    const twice = value(edited(once, [move("b", 300)]));
    const back = value(stepped(twice, "undo"));
    expect(text(back)).toBe(text(once));
    const first = value(stepped(back, "undo"));
    expect(text(first)).toBe(FILE);
    expect(first.undos).toEqual([]);
    expect(value(stepped(first, "undo"))).toBe(first);
    const again = value(stepped(value(stepped(first, "redo")), "redo"));
    expect(text(again)).toBe(text(twice));
  });

  test("a new change leaves nothing to do again", () => {
    const back = value(stepped(value(edited(start, [move("a", 10)])), "undo"));
    expect(back.redos).toHaveLength(1);
    expect(value(edited(back, [move("b", 5)])).redos).toEqual([]);
  });

  test("one that changes nothing is no step", () => {
    expect(value(edited(start, [move("a", 0)]))).toBe(start);
  });

  test("changes that go on within a second are one step", () => {
    const run = [0, 900, 1800].reduce(
      (editing, time, index) =>
        value(edited(editing, [move("a", (index + 1) * 10)], { of: "keys a", time })),
      start,
    );
    expect(run.undos).toHaveLength(1);
    const later = value(edited(run, [move("a", 40)], { of: "keys a", time: 2900 }));
    expect(later.undos).toHaveLength(2);
    const back = value(stepped(value(stepped(later, "undo")), "undo"));
    expect(text(back)).toBe(FILE);
    expect(xOf(value(stepped(back, "redo")), "a")).toBe(30);
  });
});

/** `count` moves of 甲 and 乙 in turns, as one step. */
const manyMoves = (count: number): CanvasEditing =>
  Array.from({ length: count }, (_, at) => at).reduce(
    (editing, at) =>
      value(
        edited(editing, [move("a", at + 1), move("b", 201 + at)], { of: "keys", time: at * 10 }),
      ),
    start,
  );

test("however often it goes on, a step holds one change of each thing, from what it was to what it came to", () => {
  const run = manyMoves(30);
  expect(run.undos).toHaveLength(1);
  expect(run.undos[0]?.steps).toHaveLength(2);
  expect(run.undos[0]?.done).toHaveLength(2);
  // The file written anew elsewhere: undone by its steps, not by the document there was.
  const back = value(stepped(changedElsewhere(run, opened(text(run))), "undo"));
  expect(text(back)).toBe(FILE);
  expect(xOf(value(stepped(changedElsewhere(back, opened(text(back))), "redo")), "a")).toBe(30);
});

test("moved there and back, there is nothing of it for a change made elsewhere to be in the way of", () => {
  const away = value(edited(start, [move("a", 10), move("b", 300)], { of: "keys", time: 0 }));
  const back = value(edited(away, [move("a", 0)], { of: "keys", time: 100 }));
  const now = changedElsewhere(back, opened(text(back).replace('"x":0', '"x":77')));
  expect(text(value(stepped(now, "undo")))).toBe(FILE.replace('"x":0', '"x":77'));
});

describe("a change made elsewhere", () => {
  const elsewhere = FILE.replace('"乙"', '"丙"').replace('"x":200', '"x":500');

  test("is no step, and what was done here is undone around it", () => {
    const moved = value(edited(start, [move("a", 10)]));
    const now = changedElsewhere(moved, opened(elsewhere.replace('"x":0', '"x":10')));
    expect(text(value(stepped(now, "undo")))).toBe(elsewhere);
  });

  test("is never undone: a step it is in the way of is an error", () => {
    const moved = value(edited(start, [move("b", 300)]));
    expect(stepped(changedElsewhere(moved, opened(elsewhere)), "undo")._tag).toBe("Err");
  });
});

const moving = (from: string, to: string): CanvasMove => ({
  fileTo: (file) => (file === from ? to : undefined),
  linksIn: () => [],
});

test("files that move are named where they are, by what is undone too", () => {
  const removed = value(edited(start, [{ type: "removeNode", id: "a" }]));
  const moved = filesMovedIn(removed, moving("想法.md", "舊/想法.md"));
  expect(text(value(stepped(moved, "undo")))).toContain('"file":"舊/想法.md"');
});

test("files that move and are named nowhere change nothing", () => {
  const removed = value(edited(start, [{ type: "removeNode", id: "a" }]));
  expect(filesMovedIn(removed, moving("別的.md", "舊/別的.md"))).toBe(removed);
});

describe("a file gone, nobody knows where to", () => {
  const gone = (file: string) => file === "想法.md";
  const removed = value(edited(start, [move("b", 300)]));
  const steps = value(edited(removed, [{ type: "removeNode", id: "a" }]));
  const after = value(edited(steps, [move("b", 400)]));

  test("no step puts it back on the canvas, nor any before that", () => {
    const now = filesGoneFrom(after, gone);
    const back = value(stepped(now, "undo"));
    expect(xOf(back, "b")).toBe(300);
    expect(back.undos).toEqual([]);
    expect(filesGoneFrom(after, () => false)).toBe(after);
  });

  test("a step that takes it off is still undone and done again", () => {
    const undone = value(stepped(value(stepped(after, "undo")), "undo"));
    const now = filesGoneFrom(undone, gone);
    expect(now).toBe(undone);
    expect(text(value(stepped(now, "redo")))).not.toContain("想法");
  });
});
