import { describe, expect, test } from "vitest";
import {
  close,
  evenOut,
  inUse,
  type LayoutNode,
  type NodeId,
  onePane,
  open,
  type PaneItem,
  type PaneLayout,
  panesOf,
  pathsChanged,
  resize,
  show,
  shownIn,
  split,
  use,
} from "./index.ts";

const note = (name: string): PaneItem => ({ kind: "file", path: `${name}.md` });

/** The tree in short: a pane as what it shows, a split as its direction and its parts with their shares. */
const drawn = (node: LayoutNode): unknown =>
  node.kind === "pane"
    ? named(shownIn(node))
    : {
        [node.direction]: node.parts.map((part) => [
          drawn(part.node),
          Number(part.share.toFixed(3)),
        ]),
      };
const named = (item: PaneItem) => (item.kind === "file" ? item.path.replace(".md", "") : item.kind);
const shown = (layout: PaneLayout) => named(shownIn(inUse(layout)));

/** How much of the whole the pane or the split `id` takes, in both directions together. */
const shareOf = ({ root }: PaneLayout, id: NodeId): number | undefined => {
  const within = (node: LayoutNode): number | undefined => {
    if (node.id === id) return 1;
    if (node.kind === "pane") return undefined;
    for (const part of node.parts) {
      const share = within(part.node);
      if (share !== undefined) return share * part.share;
    }
    return undefined;
  };
  return within(root);
};

const idOf = (layout: PaneLayout, name: string) =>
  panesOf(layout).find((pane) => named(shownIn(pane)) === name)?.id ?? -1;

/** 甲 | 乙 | 丙, a third each, 丙 in use. */
const three = () => {
  const one = onePane(note("甲"));
  const two = split(one, idOf(one, "甲"), note("乙"), "row");
  return split(two, idOf(two, "乙"), note("丙"), "row");
};

/** The same with a line moved: 甲 takes a half, 乙 a sixth, 丙 a third. */
const adjusted = () => {
  const layout = three();
  const [before, after] = [idOf(layout, "甲"), idOf(layout, "乙")];
  const line = { split: layout.root.id, before, after };
  return resize(layout, line, 0.75, { width: 9000, height: 900 });
};
const third = (...names: readonly string[]) => ({ row: names.map((name) => [name, 0.333]) });
const half = (...names: readonly string[]) => ({ row: names.map((name) => [name, 0.5]) });

describe("a layout of one pane", () => {
  test("shows its one thing, and is in use", () => {
    const layout = onePane(note("甲"));
    expect(panesOf(layout)).toHaveLength(1);
    expect(inUse(layout).items).toEqual([note("甲")]);
    expect(shareOf(layout, inUse(layout).id)).toBe(1);
  });

  test("shows another thing in place of the last, and the same layout for the same thing", () => {
    const layout = onePane(note("甲"));
    const { id } = inUse(layout);
    expect(drawn(open(layout, id, note("乙")).root)).toBe("乙");
    expect(inUse(open(layout, id, note("乙"))).id).toBe(id);
    expect(open(layout, id, note("甲"))).toBe(layout);
  });

  test("tells things apart by what they are shown with", () => {
    const month: PaneItem = { kind: "tasks", params: { query: "month" } };
    const layout = onePane(month);
    const { id } = inUse(layout);
    expect(open(layout, id, { kind: "tasks", params: { query: "month" } })).toBe(layout);
    expect(shownIn(inUse(open(layout, id, { kind: "tasks", params: { query: "week" } })))).toEqual({
      kind: "tasks",
      params: { query: "week" },
    });
  });

  test("is never closed", () => {
    const layout = onePane(note("甲"));
    expect(close(layout, inUse(layout).id)).toBe(layout);
  });
});

describe("splitting", () => {
  test("shares all of the room evenly again, wherever it is, and the new one is in use", () => {
    const two = split(onePane(note("甲")), 1, note("乙"), "row");
    expect(drawn(two.root)).toEqual(half("甲", "乙"));
    expect(shown(two)).toBe("乙");
    const last = split(two, idOf(two, "乙"), note("丙"), "row");
    expect(drawn(last.root)).toEqual(third("甲", "乙", "丙"));
    const first = split(two, idOf(two, "甲"), note("丙"), "row");
    expect(drawn(first.root)).toEqual(third("甲", "丙", "乙"));
    expect(shown(first)).toBe("丙");
  });

  test("once a line was moved, takes half of the pane split, and leaves the others", () => {
    const layout = adjusted();
    expect(drawn(split(layout, idOf(layout, "甲"), note("丁"), "row").root)).toEqual({
      row: [
        ["甲", 0.25],
        ["丁", 0.25],
        ["乙", 0.167],
        ["丙", 0.333],
      ],
    });
  });

  test("with a line moved back, to the pixel, is even again", () => {
    const layout = three();
    const line = { split: layout.root.id, before: idOf(layout, "甲"), after: idOf(layout, "乙") };
    // 1040 in three is 346.67 for each, which the line can only be put at 347 for.
    const back = resize(adjusted(), line, 347 / (1040 * (2 / 3)), { width: 1040, height: 800 });
    const four = split(back, idOf(back, "甲"), note("丁"), "row");
    expect(drawn(four.root)).toEqual({
      row: ["甲", "丁", "乙", "丙"].map((name) => [name, 0.25]),
    });
  });

  test("the other way divides only the pane split", () => {
    const layout = three();
    const below = split(layout, idOf(layout, "乙"), note("丁"), "column");
    expect(drawn(below.root)).toEqual({
      row: [
        ["甲", 0.333],
        [
          {
            column: [
              ["乙", 0.5],
              ["丁", 0.5],
            ],
          },
          0.333,
        ],
        ["丙", 0.333],
      ],
    });
    expect(shareOf(below, idOf(below, "丁"))).toBeCloseTo(1 / 6);
  });
});

describe("the pane in use", () => {
  test("is the one last used, and another thing shown elsewhere does not change it", () => {
    const layout = use(three(), idOf(three(), "甲"));
    expect(shown(layout)).toBe("甲");
    const changed = show(layout, idOf(layout, "乙"), note("丁"));
    expect(shown(changed)).toBe("甲");
    expect(panesOf(changed).map((pane) => named(shownIn(pane)))).toEqual(["甲", "丁", "丙"]);
    expect(use(changed, inUse(changed).id)).toBe(changed);
  });
});

describe("closing", () => {
  test.each([
    ["甲", "乙", ["乙", "丙"]],
    ["乙", "甲", ["甲", "丙"]],
    ["丙", "乙", ["甲", "乙"]],
  ])("%s of three as wide leaves two as wide, %s in use", (name, next, left) => {
    const layout = use(three(), idOf(three(), name));
    const closed = close(layout, idOf(layout, name));
    expect(drawn(closed.root)).toEqual(half(...left));
    expect(shown(closed)).toBe(next);
    const again = split(closed, inUse(closed).id, note("丁"), "row");
    expect(panesOf(again).map(({ id }) => shareOf(again, id)?.toFixed(3))).toEqual(
      Array.from({ length: 3 }, () => "0.333"),
    );
  });

  test("once a line was moved, gives its room to the one on its left, which is then in use", () => {
    const layout = use(adjusted(), idOf(adjusted(), "乙"));
    const closed = close(layout, idOf(layout, "乙"));
    expect(drawn(closed.root)).toEqual({
      row: [
        ["甲", 0.667],
        ["丙", 0.333],
      ],
    });
    expect(shown(closed)).toBe("甲");
  });

  test("once a line was moved, the first gives its room to the one on its right", () => {
    const layout = use(adjusted(), idOf(adjusted(), "甲"));
    const closed = close(layout, idOf(layout, "甲"));
    expect(drawn(closed.root)).toEqual({
      row: [
        ["乙", 0.667],
        ["丙", 0.333],
      ],
    });
    expect(shown(closed)).toBe("乙");
  });

  test("one not in use leaves the one in use so", () => {
    const layout = three();
    expect(shown(close(layout, idOf(layout, "甲")))).toBe("丙");
  });

  test("the last but one of a split leaves the other in the split's place", () => {
    const layout = three();
    const below = split(layout, idOf(layout, "乙"), note("丁"), "column");
    expect(drawn(close(below, idOf(below, "乙")).root)).toEqual({
      row: [
        ["甲", 0.333],
        ["丁", 0.333],
        ["丙", 0.333],
      ],
    });
  });

  test("beside a split gives the room to all of it, its pane last used in use", () => {
    const two = split(onePane(note("甲")), 1, note("乙"), "row");
    const below = split(two, idOf(two, "甲"), note("丙"), "column");
    const layout = use(use(below, idOf(below, "甲")), idOf(below, "乙"));
    const closed = close(layout, idOf(layout, "乙"));
    expect(drawn(closed.root)).toEqual({
      column: [
        ["甲", 0.5],
        ["丙", 0.5],
      ],
    });
    expect(shown(closed)).toBe("甲");
  });

  test("a row left in a column in a row is part of the outer row", () => {
    const two = split(onePane(note("甲")), 1, note("乙"), "row");
    const column = split(two, idOf(two, "乙"), note("丙"), "column");
    const inner = split(column, idOf(column, "丙"), note("丁"), "row");
    expect(drawn(close(inner, idOf(inner, "乙")).root)).toEqual({
      row: [
        ["甲", 0.333],
        ["丙", 0.333],
        ["丁", 0.333],
      ],
    });
  });
});

test("evening out makes panes side by side as wide, those above each other counted once", () => {
  const two = split(onePane(note("甲")), 1, note("乙"), "row");
  const four = split(split(two, idOf(two, "甲"), note("丙"), "row"), 1, note("丁"), "column");
  const line = { split: four.root.id, before: idOf(four, "丙"), after: idOf(four, "乙") };
  const moved = resize(four, line, 0.7, { width: 9000, height: 900 });
  expect(drawn(moved.root)).not.toEqual(drawn(four.root));
  expect(drawn(evenOut(moved).root)).toEqual({
    row: [
      [
        {
          column: [
            ["甲", 0.5],
            ["丁", 0.5],
          ],
        },
        0.333,
      ],
      ["丙", 0.333],
      ["乙", 0.333],
    ],
  });
});

test("the change history of a note that moved is that of the note where it is now", () => {
  const layout = onePane({ kind: "history", path: "專案/甲.md", params: { version: "7" } });
  const moved = pathsChanged(layout, (path) => path.replace(/^專案/, "封存"));
  expect(shownIn(inUse(moved))).toEqual({
    kind: "history",
    path: "封存/甲.md",
    params: { version: "7" },
  });
});

test("files and folders that moved are shown where they are now, in every pane", () => {
  const one = onePane({ kind: "file", path: "專案/甲.md" });
  const two = split(one, 1, { kind: "folder", path: "專案" }, "row");
  const layout = split(two, 1, note("乙"), "column");
  const moved = pathsChanged(layout, (path) => path.replace(/^專案/, "封存"));
  expect(panesOf(moved).map(shownIn)).toEqual([
    { kind: "file", path: "封存/甲.md" },
    note("乙"),
    { kind: "folder", path: "封存" },
  ]);
  expect(inUse(moved).id).toBe(inUse(layout).id);
  expect(pathsChanged(moved, (path) => path)).toBe(moved);
});
