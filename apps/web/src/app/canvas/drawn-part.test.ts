import { expect, test } from "vitest";
import { openCanvas, parseCanvas, stepCanvas } from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { createDrawnPart } from "./drawn-part.ts";

const read = parseCanvas(
  JSON.stringify({
    nodes: Array.from({ length: 20 }, (_, index) => ({
      id: `n${index}`,
      type: "text",
      x: index * 500,
      y: 0,
      width: 400,
      height: 400,
      text: "字",
    })),
    edges: [{ id: "e", fromNode: "n0", toNode: "n1" }],
  }),
);
const canvas = read._tag === "Ok" ? read.value : panic("not a canvas");

/** `state` with the wheel turned by `dx`. */
const moved = (state: ReturnType<typeof openCanvas>, dx: number) =>
  stepCanvas(state, {
    type: "wheel",
    at: { x: 0, y: 0 },
    dx,
    dy: 0,
    unit: "pixel",
    scrollable: undefined,
    time: 0,
    held: { command: false, shift: false, alt: false },
  });

// What is on the canvas is drawn by a `memo` over this very object, so the
// same one is what keeps a frame that only moves from drawing it all again.
test("a step that brings nothing new gives the same part, one that does another", () => {
  const partOf = createDrawnPart();
  const start = openCanvas(canvas, { width: 800, height: 600 }, { x: 0, y: 0, zoom: 1 });
  const first = partOf(start, undefined);
  expect(first.nodes.map(({ id }) => id)).toEqual(["n0", "n1"]);
  expect(partOf(moved(start, 20), undefined)).toBe(first);
  const further = partOf(moved(start, 600), undefined);
  expect(further).not.toBe(first);
  expect(further.nodes.map(({ id }) => id)).toEqual(["n1", "n2", "n3"]);
});
