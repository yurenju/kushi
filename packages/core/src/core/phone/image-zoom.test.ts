import { describe, expect, test } from "vitest";
import { fitted, heldAlong, holdOf, WHOLE } from "./image-zoom.ts";

const SCREEN = { width: 400, height: 600 };
/** Fits as 400 × 200. */
const WIDE = { width: 800, height: 400 };
const pinch = (left: number, right: number, y = 0) => ({
  x: (left + right) / 2,
  y,
  apart: right - left,
});

test("as large as fits, whichever way it is long", () => {
  expect(fitted(WIDE, SCREEN)).toEqual({ width: 400, height: 200 });
  expect(fitted({ width: 100, height: 300 }, SCREEN)).toEqual({ width: 200, height: 600 });
});

test("a hold is the middle of two fingers, and how far apart they are", () => {
  expect(holdOf([])).toBeUndefined();
  expect(holdOf([{ x: 3, y: 4 }])).toEqual({ x: 3, y: 4, apart: 0 });
  expect(
    holdOf([
      { x: 0, y: 0 },
      { x: 6, y: 8 },
    ]),
  ).toEqual({ x: 3, y: 4, apart: 10 });
});

describe("fingers moved", () => {
  test("apart make it larger, what is between them staying there", () => {
    const zoom = heldAlong(WHOLE, pinch(50, 150), pinch(0, 200), WIDE, SCREEN);
    expect(zoom).toEqual({ scale: 2, x: -100, y: 0 });
  });

  test("apart make it at most four times as large, or its own size when that is more", () => {
    const wide = pinch(-1000, 1000);
    expect(heldAlong(WHOLE, pinch(-10, 10), wide, WIDE, SCREEN).scale).toBe(4);
    const huge = { width: 4000, height: 4000 };
    expect(heldAlong(WHOLE, pinch(-10, 10), wide, huge, SCREEN).scale).toBe(10);
  });

  test("together make it no smaller than it fits, back in the middle", () => {
    const large = { scale: 2, x: 150, y: 0 };
    expect(heldAlong(large, pinch(-100, 100), pinch(-10, 10), WIDE, SCREEN)).toEqual(WHOLE);
  });

  test("as one drag it as far as its edge", () => {
    const large = { scale: 4, x: 0, y: 0 };
    const at = (x: number, y: number) => ({ x, y, apart: 0 });
    expect(heldAlong(large, at(0, 0), at(30, 40), WIDE, SCREEN)).toEqual({
      scale: 4,
      x: 30,
      y: 40,
    });
    expect(heldAlong(large, at(0, 0), at(-900, 900), WIDE, SCREEN)).toEqual({
      scale: 4,
      x: -600,
      y: 100,
    });
    expect(heldAlong(WHOLE, at(0, 0), at(30, 40), WIDE, SCREEN)).toEqual(WHOLE);
  });
});
