import { describe, expect, test } from "vitest";
import {
  fits,
  hiddenPanes,
  inUse,
  type LayoutNode,
  onePane,
  panesOf,
  placesIn,
  resize,
  sizesIn,
  split,
  splitIn,
  use,
  withoutPanes,
} from "./index.ts";

const WIDE = { width: 1200, height: 800 };
const at = (width: number) => ({ width, height: 800 });

/** Panes side by side, all as wide; the last is in use. */
const row = (count: number) => {
  let layout = onePane({ kind: "tasks" });
  for (let made = 1; made < count; made += 1) {
    layout = split(layout, inUse(layout).id, { kind: "settings" }, "row");
  }
  return layout;
};
const ids = (count: number) => panesOf(row(count)).map((pane) => pane.id);
const widths = (layout: ReturnType<typeof row>, width: number) => {
  const sizes = sizesIn(layout, at(width));
  return panesOf(layout).map((pane) => sizes.get(pane.id)?.width);
};

/** Three with their lines moved: a half, a quarter, and a quarter, in use. */
const uneven = () => {
  const layout = row(3);
  const [a = 0, b = 0, c = 0] = panesOf(layout).map((pane) => pane.id);
  const roomy = { width: 9000, height: 800 };
  const first = resize(layout, { split: layout.root.id, before: a, after: b }, 0.75, roomy);
  return resize(first, { split: layout.root.id, before: b, after: c }, 0.5, roomy);
};

describe("which panes to hide", () => {
  test("none while each can be 320px wide", () => {
    expect(hiddenPanes(row(3), at(960))).toEqual([]);
    expect(hiddenPanes(row(3), at(959))).toHaveLength(1);
  });

  test("the ones longest not used first, never the one in use", () => {
    const [a = 0, b = 0, c = 0] = ids(3);
    const layout = use(use(row(3), a), b);
    expect(hiddenPanes(layout, at(900))).toEqual([c]);
    expect(hiddenPanes(layout, at(600))).toEqual([c, a]);
    expect(hiddenPanes(layout, at(100))).toEqual([c, a]);
  });

  test("choosing a hidden one shows it, in its old place, and hides another", () => {
    const [a = 0, b = 0, c = 0] = ids(3);
    const layout = use(use(row(3), a), b);
    const back = use(layout, c);
    expect(hiddenPanes(back, at(900))).toEqual([a]);
    expect(panesOf(back).map((pane) => pane.id)).toEqual([a, b, c]);
    // Wide again, all are there as they were.
    expect(back.root).toEqual(layout.root);
  });

  test("one above another takes no more width, but height", () => {
    const layout = split(row(2), inUse(row(2)).id, { kind: "activity" }, "column");
    expect(hiddenPanes(layout, at(640))).toEqual([]);
    const [first] = layout.used.toReversed();
    expect(hiddenPanes(layout, { width: 640, height: 480 })).toEqual([]);
    expect(hiddenPanes(layout, { width: 640, height: 479 })[0]).toBe(first);
  });

  test("the rest take the room of those hidden, as they stood to each other", () => {
    const layout = uneven();
    const [a = 0, b = 0, c = 0] = ids(3);
    const seen = withoutPanes(layout.root, [b]);
    const shares = (node: LayoutNode | undefined) =>
      node?.kind === "split" ? node.parts.map((part) => [part.node.id, part.share]) : [];
    expect(shares(seen)).toEqual([
      [a, 0.5 / 0.75],
      [c, 0.25 / 0.75],
    ]);
    expect(withoutPanes(layout.root, [a, b])?.id).toBe(c);
  });
});

describe("splitting in a window", () => {
  /** 1000 and 600 in 1600, the first in use. */
  const adjusted = () => {
    const two = row(2);
    const [before = 0, after = 0] = panesOf(two).map((pane) => pane.id);
    return use(resize(two, { split: two.root.id, before, after }, 0.625, at(1600)), before);
  };

  test("makes all as wide while they were so", () => {
    const layout = splitIn(row(2), inUse(row(2)).id, { kind: "tasks" }, "row", at(1600));
    expect(layout && widths(layout, 1600).map((width) => Math.round(width ?? 0))).toEqual([
      533, 533, 533,
    ]);
  });

  test("takes half once a line was moved, while every pane is 320px at least", () => {
    const two = adjusted();
    const layout = splitIn(two, inUse(two).id, { kind: "tasks" }, "row", at(1600));
    expect(layout && widths(layout, 1600)).toEqual([500, 500, 600]);
  });

  test("makes all as wide once half would be too narrow", () => {
    const two = adjusted();
    const second = panesOf(two)[1]?.id ?? 0;
    const layout = splitIn(two, second, { kind: "tasks" }, "row", WIDE);
    expect(layout && widths(layout, 1200).map((width) => Math.round(width ?? 0))).toEqual([
      400, 400, 400,
    ]);
  });

  test("is not done with no room for one more", () => {
    const three = row(3);
    expect(splitIn(three, inUse(three).id, { kind: "tasks" }, "row", WIDE)).toBeUndefined();
    expect(fits(three, at(960))).toBe(true);
    // Nor with one hidden: it would only hide another.
    expect(hiddenPanes(three, at(900))).toHaveLength(1);
    expect(splitIn(three, inUse(three).id, { kind: "tasks" }, "row", at(900))).toBeUndefined();
  });
});

describe("moving the line between two panes", () => {
  const two = row(2);
  const line = (() => {
    const [before = 0, after = 0] = panesOf(two).map((pane) => pane.id);
    return { split: two.root.id, before, after };
  })();

  test("gives each what is on its side", () => {
    expect(widths(resize(two, line, 0.4, WIDE), 1200)).toEqual([480, 720]);
  });

  test("leaves each 320px", () => {
    expect(widths(resize(two, line, 0.1, WIDE), 1200)[0]).toBeCloseTo(320);
    expect(widths(resize(two, line, 0.99, WIDE), 1200)[1]).toBeCloseTo(320);
  });

  test("changes no other pane", () => {
    const three = uneven();
    const [a = 0, b = 0, c = 0] = ids(3);
    const moved = resize(three, { split: three.root.id, before: b, after: c }, 0.6, at(2000));
    expect(widths(moved, 2000)).toEqual([1000, 600, 400]);
    // With 2 hidden the line is between 1 and 3, which 2 keeps its share beside.
    const past = resize(three, { split: three.root.id, before: a, after: c }, 0.5, at(2000), [b]);
    expect(widths(past, 2000)).toEqual([750, 500, 750]);
  });

  test("does nothing where there is no such line, or no room to move it", () => {
    expect(resize(two, { ...line, after: 99 }, 0.4, WIDE)).toBe(two);
    expect(resize(two, line, 0.4, at(600))).toBe(two);
  });
});

describe("placesIn", () => {
  const file = (path: string) => ({ kind: "file", path }) as const;
  /** The first a quarter, the others half of the rest each. */
  const three = () => {
    const two = split(onePane(file("a.md")), 1, file("b.md"), "row");
    const moved = resize(two, { split: 3, before: 1, after: 2 }, 0.25, at(1600));
    return split(moved, 2, file("c.md"), "row");
  };

  test("panes side by side start where the one before ends, with a line between two", () => {
    const { panes, lines } = placesIn(three());
    expect(panes.get(1)).toEqual({ x: 0, y: 0, width: 0.25, height: 1 });
    expect(panes.get(2)).toEqual({ x: 0.25, y: 0, width: 0.375, height: 1 });
    expect(panes.get(4)).toEqual({ x: 0.625, y: 0, width: 0.375, height: 1 });
    expect(lines.map((line) => line.at)).toEqual([
      { split: 3, before: 1, after: 2 },
      { split: 3, before: 2, after: 4 },
    ]);
    expect(lines[0]).toMatchObject({
      direction: "row",
      x: 0.25,
      y: 0,
      length: 1,
      before: 0.25,
      both: 0.625,
    });
  });

  test("a hidden pane has no place, and the line is between those beside it", () => {
    const { panes, lines } = placesIn(three(), [2]);
    expect(panes.get(2)).toBeUndefined();
    expect(panes.get(1)?.width).toBeCloseTo(0.4);
    expect(lines.map((line) => line.at)).toEqual([{ split: 3, before: 1, after: 4 }]);
  });

  test("one below another, a line across", () => {
    const { panes, lines } = placesIn(split(onePane(file("a.md")), 1, file("b.md"), "column"));
    expect(panes.get(2)).toEqual({ x: 0, y: 0.5, width: 1, height: 0.5 });
    expect(lines[0]).toMatchObject({ direction: "column", x: 0, y: 0.5, length: 1 });
  });
});
