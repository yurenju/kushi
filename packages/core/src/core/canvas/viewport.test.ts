import { expect, test } from "vitest";
import { fitView, revealing, viewBetween } from "./viewport.ts";
import { rectToScreen, toScreen } from "./index.ts";

const size = { width: 1000, height: 500 };

test("fitting shows all of it in the middle, never larger than life", () => {
  const view = fitView({ x: -3000, y: 100, width: 5000, height: 1000 }, size);
  const shown = rectToScreen(view, { x: -3000, y: 100, width: 5000, height: 1000 });
  expect(shown.x).toBeCloseTo(40);
  expect(shown.width).toBeCloseTo(920);
  expect(shown.y + shown.height / 2).toBeCloseTo(250);
  expect(fitView({ x: 0, y: 0, width: 10, height: 10 }, size).zoom).toBe(1);
  expect(fitView({ x: 5, y: 5, width: 0, height: 0 }, size)).toEqual({ x: -495, y: -245, zoom: 1 });
});

test("nothing to fit, or nowhere to show it, is the origin at its own size", () => {
  const origin = { x: 0, y: 0, zoom: 1 };
  expect(fitView(undefined, size)).toEqual(origin);
  expect(fitView({ x: 9, y: 9, width: 9, height: 9 }, { width: 0, height: 0 })).toEqual(origin);
});

test("revealing moves only as far as it takes", () => {
  const view = { x: 0, y: 0, zoom: 1 };
  const at = (x: number, y: number) => ({ x, y, width: 100, height: 100 });
  expect(revealing(view, size, at(0, 0), 20)).toEqual(view);
  expect(revealing(view, size, at(950, 0), 20)).toEqual({ ...view, x: 70 });
  expect(revealing(view, size, at(-30, -400), 20)).toEqual({ x: -50, y: -420, zoom: 1 });
  // One larger than the pane shows from its top left corner.
  expect(revealing(view, size, { x: 300, y: 300, width: 5000, height: 5000 }, 20)).toEqual({
    x: 280,
    y: 280,
    zoom: 1,
  });
});

test("on the way from a view to another, what both show at one place stays there", () => {
  const from = { x: 0, y: 0, zoom: 1 };
  const to = { x: 100, y: 50, zoom: 2 };
  // (200, 100) is at (200, 100) in both.
  for (const progress of [0, 0.3, 0.7, 1]) {
    const point = toScreen(viewBetween(from, to, progress), { x: 200, y: 100 });
    expect(point.x).toBeCloseTo(200);
    expect(point.y).toBeCloseTo(100);
  }
  expect(viewBetween(from, to, 1)).toEqual(to);
  expect(viewBetween(from, { x: 10, y: 0, zoom: 1 }, 0.5)).toEqual({ x: 5, y: 0, zoom: 1 });
});
