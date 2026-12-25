import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { nextOnTab, parseCanvas } from "./index.ts";

const node = (id: string, type: "text" | "group", x: number, y: number, size: number) => ({
  id,
  type,
  x,
  y,
  width: size,
  height: size,
});
const parsed = parseCanvas(
  JSON.stringify({
    nodes: [
      node("group", "group", -50, -50, 400),
      node("a", "text", 0, 0, 100),
      node("b", "text", 50, 50, 100),
      node("far", "text", -900.5, -900, 10),
    ],
    edges: [
      { id: "a to b", fromNode: "a", toNode: "b" },
      { id: "b to far", fromNode: "b", toNode: "far" },
      { id: "far to a", fromNode: "far", toNode: "a" },
      { id: "far to group", fromNode: "far", toNode: "group" },
    ],
  }),
);
const canvas = parsed._tag === "Ok" ? parsed.value : panic("no canvas");
const near = { x: 140, y: 140, width: 5, height: 5 };
const nowhere = { x: 1000, y: 1000, width: 10, height: 10 };

describe("over the cards and groups", () => {
  const next = (from: string | undefined, step: 1 | -1, area = near) =>
    nextOnTab(canvas, area, from, undefined, step);

  test("starts at the first in sight, or the first of all", () => {
    expect(next(undefined, 1)).toBe("group");
    expect(next(undefined, 1, { ...near, x: -899, y: -899 })).toBe("far");
    expect(next(undefined, 1, nowhere)).toBe("group");
  });

  test("goes in the file's order, whatever is in sight, and out at either end", () => {
    expect(next("group", 1, nowhere)).toBe("a");
    expect(next("a", 1)).toBe("b");
    expect(next("a", -1)).toBe("group");
    expect(next("far", 1)).toBeUndefined();
    expect(next("group", -1)).toBeUndefined();
    expect(next(undefined, -1)).toBeUndefined();
    expect(next("no longer there", 1)).toBeUndefined();
  });
});

describe("from an edge", () => {
  test("goes over those of the card asked for, then on from that card, or back to it", () => {
    const next = (from: string, step: 1 | -1) => nextOnTab(canvas, near, from, "a", step);
    expect(next("a to b", 1)).toBe("far to a");
    expect(next("far to a", 1)).toBe("b");
    expect(next("far to a", -1)).toBe("a to b");
    expect(next("a to b", -1)).toBe("a");
  });

  test("goes over those of the card it comes from when none was asked for, or one it is not at", () => {
    for (const asked of [undefined, "b"]) {
      expect(nextOnTab(canvas, near, "far to a", asked, 1)).toBe("far to group");
      expect(nextOnTab(canvas, near, "far to a", asked, -1)).toBe("b to far");
    }
  });

  test("after the last of the last card it leaves", () => {
    expect(nextOnTab(canvas, near, "far to group", "far", 1)).toBeUndefined();
    expect(nextOnTab(canvas, near, "far to group", "group", 1)).toBe("a");
  });
});
