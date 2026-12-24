import { describe, expect, test } from "vitest";
import { type Edge, edgePath, labelArea } from "./index.ts";

const edge = (fields: { from?: Partial<Edge["from"]>; to?: Partial<Edge["to"]> }): Edge => ({
  id: "e",
  from: { node: "a", side: undefined, arrow: false, ...fields.from },
  to: { node: "b", side: undefined, arrow: true, ...fields.to },
  color: undefined,
  label: "",
});
const card = (x: number, y: number) => ({ x, y, width: 100, height: 50 });

test("an edge goes between the sides the file names", () => {
  const path = edgePath(
    edge({ from: { side: "top", arrow: true }, to: { side: "left" } }),
    card(0, 0),
    card(300, 200),
  );
  expect(path.start).toEqual({ x: 50, y: 0 });
  expect(path.end).toEqual({ x: 300, y: 225 });
  // It leaves upwards and arrives from the left.
  expect(path.controls[0].x).toBe(50);
  expect(path.controls[0].y).toBeLessThan(0);
  expect(path.controls[1].x).toBeLessThan(300);
  expect(path.controls[1].y).toBe(225);
  expect(path.startArrow?.[0]).toEqual(path.start);
  expect(path.endArrow?.[0]).toEqual(path.end);
  // The rest of an arrow is outside the card.
  expect(path.endArrow?.slice(1).every(({ x }) => x < 300)).toBe(true);
  expect(path.startArrow?.slice(1).every(({ y }) => y < 0)).toBe(true);
});

test.each([
  ["right of it", card(300, 20), { x: 100, y: 25 }, { x: 300, y: 45 }],
  ["left of it", card(-300, 20), { x: 0, y: 25 }, { x: -200, y: 45 }],
  ["below it", card(20, 300), { x: 50, y: 50 }, { x: 70, y: 300 }],
  ["above it", card(20, -300), { x: 50, y: 0 }, { x: 70, y: -250 }],
])("without sides, it goes between the ones facing each other: %s", (_, to, start, end) => {
  const path = edgePath(edge({}), card(0, 0), to);
  expect(path.start).toEqual(start);
  expect(path.end).toEqual(end);
  expect(path.startArrow).toBeUndefined();
});

test("the text of a straight edge goes half way", () => {
  expect(edgePath(edge({}), card(0, 0), card(300, 0)).middle).toEqual({ x: 200, y: 25 });
});

describe("the area an edge's text takes", () => {
  const middle = { x: 1000, y: 500 };

  test("none without one, and around the middle with one", () => {
    expect(labelArea("", middle)).toBeUndefined();
    expect(labelArea("接著", middle)).toEqual({ x: 880, y: 490, width: 240, height: 20 });
  });

  test("is higher for a text of many lines, written or wrapped", () => {
    const heightOf = (label: string) => labelArea(label, middle)?.height ?? 0;
    expect(heightOf("一\n二\n三")).toBe(60);
    // At most 240 wide, seventeen characters fit a line.
    expect(heightOf("字".repeat(160))).toBeGreaterThanOrEqual(200);
  });
});
