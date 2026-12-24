import * as fc from "fast-check";
import { expect, test } from "vitest";
import { type CanvasEvent, distance, openCanvas, stepCanvas } from "./index.ts";

const point = fc.record({
  x: fc.integer({ min: 0, max: 800 }),
  y: fc.integer({ min: 0, max: 600 }),
});
const start = openCanvas({ nodes: [], edges: [] }, { width: 800, height: 600 }, undefined);
const held = { command: false, shift: false, alt: false };

test("where a drag ends depends on its press and its release, not on what is between", () => {
  fc.assert(
    fc.property(point, fc.array(point), point, (from, between, to) => {
      fc.pre(distance(from, to) > 4);
      const press: CanvasEvent = {
        type: "down",
        pointer: 1,
        touch: false,
        at: from,
        time: 0,
        held,
        scrollable: undefined,
      };
      const release: CanvasEvent = { type: "up", pointer: 1, at: to, time: 0, held };
      const moves = between.map((at): CanvasEvent => ({
        type: "move",
        pointer: 1,
        at,
        time: 0,
        held,
        pressed: true,
      }));
      const { view, gesture } = [press, ...moves, release].reduce(stepCanvas, start);
      expect(view.x).toBeCloseTo(from.x - to.x);
      expect(view.y).toBeCloseTo(from.y - to.y);
      expect(gesture.kind).toBe("idle");
    }),
  );
});
