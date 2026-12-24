// A step of moving or zooming a canvas (白板) costs what comes and goes at
// its edges, not what the canvas has: from the same place it makes exactly
// as many changes on the big canvas as on a small one with the same around
// that place. A count is the same on any machine, so there is no limit to
// tune, only equality (as in editor.dom-changes.test.ts). How long it takes
// is for canvas.perf.test.ts.
import { afterEach, expect, test } from "vitest";
import type { Rect } from "@kushi/core/core/canvas/index.ts";
import { mouse } from "../editor/view/testing.ts";
import { AMONG_CARDS, canvasLayer, openBigCanvas } from "./canvas-testing.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { unmountApps } from "./testing.tsx";

afterEach(unmountApps);

/** What a canvas lies in the order of: its cards, groups and edges, by what they are and their ids. */
const nameOf = (node: Node): string | undefined => {
  if (!(node instanceof Element)) return undefined;
  for (const kind of ["card", "group", "edge"]) {
    const id = node.getAttribute(`data-${kind}`);
    if (id !== null) return `${kind} ${id}`;
  }
  return undefined;
};

/** The cards, groups and edges a turn of the wheel added, removed or changed, and at which level it ended. */
const changesOf = async (dx: number, dy: number, keys: ["Control"] | []) => {
  const { view, pane } = canvasSnapshot();
  const changes: string[] = [];
  const take = (records: readonly MutationRecord[]) => {
    for (const { type, target, addedNodes, removedNodes, attributeName } of records) {
      const name = nameOf(target);
      if (type === "attributes" && name !== undefined && attributeName !== "data-content") {
        changes.push(`changed ${name}`);
      }
      for (const node of addedNodes) if (nameOf(node)) changes.push(`added ${nameOf(node)}`);
      for (const node of removedNodes) if (nameOf(node)) changes.push(`removed ${nameOf(node)}`);
    }
  };
  const observer = new MutationObserver(take);
  observer.observe(canvasLayer(), { subtree: true, childList: true, attributes: true });
  await mouse.wheel(pane.x + pane.width / 2, pane.y + pane.height / 2, dx, dy, keys);
  await expect.poll(() => canvasSnapshot().view).not.toEqual(view);
  await settled();
  take(observer.takeRecords());
  observer.disconnect();
  return { changes: changes.toSorted(), detail: canvasSnapshot().detail };
};

const inBoth = async (zoom: number, step: [number, number, ["Control"] | []]) => {
  const view = { ...AMONG_CARDS, zoom };
  await openBigCanvas(view);
  const big = await changesOf(...step);
  const drawn = document.querySelectorAll("[data-card]").length;
  unmountApps();
  // Far enough around that what is near the pane, and its edges, are all there.
  const reach = 2500 / zoom;
  const around: Rect = {
    x: view.x - reach,
    y: view.y - reach,
    width: 2 * reach,
    height: 2 * reach,
  };
  await openBigCanvas(view, around);
  const small = await changesOf(...step);
  return { big, small, drawn };
};

test.each<[string, number, number, number]>([
  ["the content of cards", 0.6, 200, 0],
  ["the content of cards, down", 0.6, 0, 200],
  ["their names", 0.25, 200, 80],
])("moving over %s", async (_, zoom, dx, dy) => {
  const { big, small, drawn } = await inBoth(zoom, [dx, dy, []]);
  expect(big).toEqual(small);
  // Something came, or the count tells nothing, and what stayed was left alone.
  expect(big.changes.some((change) => change.startsWith("added card"))).toBe(true);
  expect(big.changes.filter((change) => change.startsWith("changed"))).toEqual([]);
  expect(big.changes.length).toBeLessThan(drawn);
});

test("zooming out, within a level and into the next", async () => {
  const within = await inBoth(0.6, [0, 20, ["Control"]]);
  expect(within.big).toEqual(within.small);
  expect(within.big.detail).toBe("content");
  unmountApps();
  const over = await inBoth(0.5, [0, 40, ["Control"]]);
  expect(over.big).toEqual(over.small);
  expect(over.big.detail).toBe("names");
  // What shows less is the same card.
  expect(over.big.changes.filter((change) => change.startsWith("removed"))).toEqual([]);
});

test("moving over blocks adds and removes nothing", async () => {
  await openBigCanvas({ x: -22_000, y: -19_000, zoom: 0.05 });
  expect(canvasSnapshot().blocks.length).toBeGreaterThan(100);
  const { changes } = await changesOf(100, 0, []);
  expect(changes.filter((change) => change.includes("ed card "))).toEqual([]);
});
