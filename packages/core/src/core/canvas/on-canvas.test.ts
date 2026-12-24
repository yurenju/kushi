import { expect, test } from "vitest";
import { cardAt } from "./on-canvas.ts";
import { nextNode, nodesIn, nodesShown, parseCanvas } from "./index.ts";

const parsed = parseCanvas(
  JSON.stringify({
    nodes: [
      { id: "group", type: "group", x: -50, y: -50, width: 400, height: 400 },
      { id: "below", type: "text", x: 0, y: 0, width: 100, height: 100 },
      { id: "above", type: "text", x: 50, y: 50, width: 100, height: 100 },
      { id: "cover", type: "group", x: 0, y: 0, width: 200, height: 200 },
      { id: "far", type: "text", x: -900.5, y: -900, width: 10, height: 10 },
    ],
  }),
);
const canvas = parsed._tag === "Ok" ? parsed.value : { nodes: [], edges: [] };

test("the card on top is the one at a point, and a group is empty canvas", () => {
  expect(cardAt(canvas, { x: 60, y: 60 })?.id).toBe("above");
  expect(cardAt(canvas, { x: 10, y: 10 })?.id).toBe("below");
  expect(cardAt(canvas, { x: 200, y: 200 })).toBeUndefined();
  expect(cardAt(canvas, { x: -895.5, y: -895 })?.id).toBe("far");
});

test("an area holds what is in it, even partly, in the file's order", () => {
  const ids = (x: number, y: number, width: number, height: number) =>
    nodesIn(canvas, { x, y, width, height }).map(({ id }) => id);
  expect(ids(110, 110, 10, 10)).toEqual(["group", "above", "cover"]);
  expect(ids(-1000, -1000, 2000, 2000)).toEqual(["group", "below", "above", "cover", "far"]);
  expect(ids(1000, 1000, 10, 10)).toEqual([]);
});

test("what is shown is what is in the area, and what is kept wherever it is, in the file's order", () => {
  const area = { x: 1000, y: 1000, width: 10, height: 10 };
  const ids = (keep: readonly string[]) => nodesShown(canvas, area, keep).map(({ id }) => id);
  expect(ids([])).toEqual([]);
  expect(ids(["far", "below", "not there"])).toEqual(["below", "far"]);
});

test("the keyboard starts at the first in sight, or the first of all, and goes in the file's order", () => {
  const near = { x: 140, y: 140, width: 5, height: 5 };
  const nowhere = { x: 1000, y: 1000, width: 10, height: 10 };
  const next = (from: string | undefined, step: 1 | -1, area = near) =>
    nextNode(canvas, area, from, step)?.id;
  expect(next(undefined, 1)).toBe("group");
  expect(next(undefined, 1, { ...near, x: -899, y: -899 })).toBe("far");
  expect(next(undefined, 1, nowhere)).toBe("group");
  expect(next("group", 1, nowhere)).toBe("below");
  expect(next("below", -1)).toBe("group");
  // Out of the canvas again.
  expect(next("far", 1)).toBeUndefined();
  expect(next("group", -1)).toBeUndefined();
  expect(next(undefined, -1)).toBeUndefined();
});
