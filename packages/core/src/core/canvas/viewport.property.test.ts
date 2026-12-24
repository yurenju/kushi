import * as fc from "fast-check";
import { expect, test } from "vitest";
import { contains } from "./geometry.ts";
import { cardAt } from "./on-canvas.ts";
import { fitView, toCanvas, zoomAt } from "./viewport.ts";
import { type Canvas, nodesIn, type Rect, rectToScreen, shownArea, toScreen } from "./index.ts";

const number = (min: number, max: number) => fc.double({ min, max, noNaN: true });
const place = fc.record({ x: number(-50_000, 50_000), y: number(-50_000, 50_000) });
const view = fc.tuple(place, number(0.012, 2)).map(([corner, zoom]) => ({ ...corner, zoom }));
const size = fc.record({ width: number(100, 3000), height: number(100, 2000) });
const onScreen = fc.record({ x: number(0, 3000), y: number(0, 2000) });
const rect: fc.Arbitrary<Rect> = fc
  .tuple(place, number(0, 1000), number(0, 1000))
  .map(([corner, width, height]) => ({ ...corner, width, height }));
const canvas: fc.Arbitrary<Canvas> = fc
  .array(fc.tuple(rect, fc.boolean()), { maxLength: 40 })
  .map((nodes) => ({
    nodes: nodes.map(([area, group], index) => {
      const base = { id: `${index}`, rect: area, color: undefined };
      return group
        ? { ...base, kind: "group", label: "", background: undefined }
        : { ...base, kind: "text", text: "" };
    }),
    edges: [],
  }));

test("a point taken to the screen and back is the same point", () => {
  fc.assert(
    fc.property(view, place, (shown, point) => {
      const back = toCanvas(shown, toScreen(shown, point));
      expect(back.x).toBeCloseTo(point.x, 4);
      expect(back.y).toBeCloseTo(point.y, 4);
    }),
  );
});

test("the point under the pointer stays there however it is zoomed", () => {
  fc.assert(
    fc.property(view, onScreen, number(0.01, 100), (shown, pointer, factor) => {
      const after = toScreen(zoomAt(shown, pointer, factor), toCanvas(shown, pointer));
      expect(after.x).toBeCloseTo(pointer.x, 4);
      expect(after.y).toBeCloseTo(pointer.y, 4);
    }),
  );
});

test("what is on the pane is what looking at each node one by one finds", () => {
  fc.assert(
    fc.property(canvas, view, size, (drawn, shown, pane) => {
      const found = nodesIn(drawn, shownArea(shown, pane)).map(({ id }) => id);
      const each = drawn.nodes
        .filter(({ rect: area }) => {
          const on = rectToScreen(shown, area);
          // Half a pixel either way is rounding.
          return (
            on.x + on.width > 0.5 &&
            on.y + on.height > 0.5 &&
            on.x < pane.width - 0.5 &&
            on.y < pane.height - 0.5
          );
        })
        .map(({ id }) => id);
      expect(found).toEqual(expect.arrayContaining(each));
      const near = nodesIn(drawn, shownArea(shown, pane, 1)).map(({ id }) => id);
      expect(near).toEqual(expect.arrayContaining(found));
    }),
  );
});

test("the card at a point is the last one that holds it", () => {
  fc.assert(
    fc.property(canvas, place, (drawn, point) => {
      const under = drawn.nodes.filter(
        (node) => node.kind !== "group" && contains(node.rect, point),
      );
      expect(cardAt(drawn, point)).toBe(under.at(-1));
    }),
  );
});

test("fitting shows all of it", () => {
  fc.assert(
    fc.property(rect, size, (bounds, pane) => {
      const on = rectToScreen(fitView(bounds, pane), bounds);
      expect(on.x).toBeGreaterThanOrEqual(0);
      expect(on.y).toBeGreaterThanOrEqual(0);
      expect(on.x + on.width).toBeLessThanOrEqual(pane.width);
      expect(on.y + on.height).toBeLessThanOrEqual(pane.height);
    }),
  );
});
