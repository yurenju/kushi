import * as fc from "fast-check";
import { expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  close,
  evenOut,
  fits,
  hiddenPanes,
  inUse,
  type LayoutNode,
  onePane,
  open,
  openIn,
  type PaneItem,
  type PaneLayout,
  panesOf,
  parseLayout,
  pathsChanged,
  resize,
  show,
  shownIn,
  split,
  splitIn,
  turnInto,
  use,
  withoutPanes,
  writeLayout,
} from "./index.ts";

const item: fc.Arbitrary<PaneItem> = fc.oneof(
  fc
    .constantFrom("甲.md", "專案/乙.md", "板.canvas")
    .map((path) => ({ kind: "file", path }) as const),
  fc.constant({ kind: "day", day: "2026-12-10" } as const),
  fc.constantFrom("week", "month").map((query) => ({ kind: "tasks", params: { query } }) as const),
  fc.constantFrom({ kind: "settings" } as const, { kind: "activity" } as const),
);
const direction = fc.constantFrom("row" as const, "column" as const);
const room = fc.record({
  width: fc.integer({ min: 100, max: 3000 }),
  height: fc.integer({ min: 100, max: 2000 }),
});

/** An operation, on whichever pane `on` comes to; `count` is how many panes there are to be after it. */
type Step = (layout: PaneLayout, on: number) => { layout: PaneLayout; count: number };

const splitsOf = (node: LayoutNode): readonly Extract<LayoutNode, { kind: "split" }>[] =>
  node.kind === "pane" ? [] : [node, ...node.parts.flatMap((part) => splitsOf(part.node))];

const same = (layout: PaneLayout, next: PaneLayout) => ({
  layout: next,
  count: panesOf(layout).length,
});
const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.tuple(item, direction).map(([it, way]): Step => (layout, on) => ({
      layout: split(layout, on, it, way),
      count: panesOf(layout).length + 1,
    })),
  },
  {
    weight: 2,
    arbitrary: fc.tuple(item, direction, room).map(([it, way, within]): Step => (layout, on) => {
      const next = splitIn(layout, on, it, way, within);
      if (next === undefined) return same(layout, layout);
      return { layout: next, count: panesOf(layout).length + 1 };
    }),
  },
  {
    weight: 3,
    arbitrary: fc.constant<Step>((layout, on) => ({
      layout: close(layout, on),
      count: Math.max(1, panesOf(layout).length - 1),
    })),
  },
  item.map(
    (it): Step =>
      (layout, on) =>
        same(layout, open(layout, on, it)),
  ),
  item.map(
    (it): Step =>
      (layout, on) =>
        same(layout, show(layout, on, it)),
  ),
  fc.constant<Step>((layout, on) => same(layout, use(layout, on))),
  fc.constant<Step>((layout) => same(layout, evenOut(layout))),
  fc.constant<Step>((layout) =>
    same(
      layout,
      pathsChanged(layout, (path) => `封存/${path}`),
    ),
  ),
  fc
    .tuple(fc.nat(), fc.nat(), fc.double({ min: 0, max: 1, noNaN: true }), room)
    .map(([which, line, share, within]): Step => (layout) => {
      const splits = splitsOf(layout.root);
      const at = splits[which % Math.max(1, splits.length)];
      if (at === undefined) return same(layout, layout);
      const index = line % (at.parts.length - 1);
      const [before, after] = at.parts.slice(index, index + 2);
      if (before === undefined || after === undefined) return same(layout, layout);
      const between = { split: at.id, before: before.node.id, after: after.node.id };
      return same(layout, resize(layout, between, share, within));
    }),
);

/** What is wrong with the tree under `node`. */
const faultsIn = (node: LayoutNode): readonly string[] => {
  if (node.kind === "pane") {
    return node.items[node.shown] === undefined ? [`pane ${node.id} shows nothing`] : [];
  }
  const total = node.parts.reduce((sum, part) => sum + part.share, 0);
  return [
    ...(node.parts.length > 1 ? [] : [`split ${node.id} has only one side`]),
    ...(Math.abs(total - 1) < 1e-9 ? [] : [`split ${node.id} adds up to ${total}`]),
    ...(node.parts.every((part) => part.share > 0) ? [] : [`split ${node.id} has a side of 0`]),
    // Two splits the same way, one in the other, would be one.
    ...(node.parts.some(
      (part) => part.node.kind === "split" && part.node.direction === node.direction,
    )
      ? [`split ${node.id} has one the same way in it`]
      : []),
    ...node.parts.flatMap((part) => faultsIn(part.node)),
  ];
};

test("whatever is done, every pane is there once, the shares add up to one, and one pane is in use", () => {
  fc.assert(
    fc.property(
      item,
      fc.array(fc.tuple(step, fc.nat()), { maxLength: 30 }),
      room,
      (first, steps, within) => {
        let layout = onePane(first);
        for (const [apply, which] of steps) {
          const panes = panesOf(layout);
          const done = apply(layout, panes[which % panes.length]?.id ?? 0);
          layout = done.layout;
          const ids = panesOf(layout).map((pane) => pane.id);
          expect(ids).toHaveLength(done.count);
          expect(new Set(ids).size).toBe(ids.length);
          expect(new Set(layout.used)).toEqual(new Set(ids));
          expect(layout.used).toHaveLength(ids.length);
          expect(ids).toContain(inUse(layout).id);
          expect(faultsIn(layout.root)).toEqual([]);
        }

        const hidden = hiddenPanes(layout, within);
        expect(hidden).not.toContain(inUse(layout).id);
        const seen = withoutPanes(layout.root, hidden);
        expect(seen === undefined ? ["nothing is left"] : faultsIn(seen)).toEqual([]);
        // All that are left fit, unless it is only the one in use.
        const left = hidden.reduce(close, layout);
        expect(hidden.length === layout.used.length - 1 || fits(left, within)).toBe(true);
        expect(parseLayout(writeLayout(layout))).toEqual({ _tag: "Ok", value: layout });
      },
    ),
  );
});

test("a pane is split in a window only when all of them fit then", () => {
  fc.assert(
    fc.property(
      item,
      fc.array(fc.tuple(item, direction, fc.nat())),
      room,
      (first, more, within) => {
        const layout = more.reduce((last, [it, way, which]) => {
          const panes = panesOf(last);
          const on = panes[which % panes.length]?.id ?? panic("no pane");
          return splitIn(last, on, it, way, within) ?? last;
        }, onePane(first));
        expect(panesOf(layout).length === 1 || fits(layout, within)).toBe(true);
        expect(panesOf(layout).length === 1 || hiddenPanes(layout, within).length === 0).toBe(true);
      },
    ),
  );
});

test("whatever is opened where, a note and a day are each in one pane at most", () => {
  const opening = fc.tuple(item, fc.nat(), fc.constantFrom("open", "beside", "turn"));
  fc.assert(
    fc.property(item, fc.array(opening, { maxLength: 30 }), (first, openings) => {
      const layout = openings.reduce((last, [it, which, how]) => {
        const panes = panesOf(last);
        const on = panes[which % panes.length]?.id ?? panic("no pane");
        if (how === "turn") return turnInto(last, on, it);
        const at = how === "beside" ? split(last, on, { kind: "start" }, "row") : last;
        return openIn(at, how === "beside" ? inUse(at).id : on, it);
      }, onePane(first));
      const names = panesOf(layout)
        .map(shownIn)
        // A canvas (白板) may be in several.
        .filter((one) => (one.kind === "file" ? one.path.endsWith(".md") : one.kind === "day"))
        .map((shown) => ("path" in shown ? shown.path : shown.kind));
      expect(new Set(names).size).toBe(names.length);
    }),
  );
});
