// A step of moving or zooming a canvas (白板) costs what comes and goes at
// its edges, not what the canvas has: from the same place it makes exactly
// as many changes on the big canvas as on a small one with the same around
// that place. A count is the same on any machine, so there is no limit to
// tune, only equality (as in editor.dom-changes.test.ts). How long it takes
// is for canvas.perf.test.ts.
import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { distance, newTextCard, type Rect } from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { mouse } from "../editor/view/testing.ts";
import {
  AMONG_CARDS,
  bigCards,
  canvasLayer,
  middleOf,
  middleOfRect,
  openAtBigGroup,
  openBigCanvas,
} from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { runInPalette, unmountApps } from "./testing.tsx";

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

/** The cards, groups and edges that `act` added, removed or changed. */
const changesIn = async (act: () => Promise<void>) => {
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
  await act();
  await settled();
  take(observer.takeRecords());
  observer.disconnect();
  return changes.toSorted();
};

/** What a turn of the wheel changed, and at which level it ended. */
const changesOf = async (dx: number, dy: number, keys: ["Control"] | []) => {
  const { view, pane } = canvasSnapshot();
  const changes = await changesIn(async () => {
    await mouse.wheel(pane.x + pane.width / 2, pane.y + pane.height / 2, dx, dy, keys);
    await expect.poll(() => canvasSnapshot().view).not.toEqual(view);
  });
  return { changes, detail: canvasSnapshot().detail };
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

test("writing in a card on the big canvas changes nothing of any other, from start to end", async () => {
  await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
  const { store } = paneOnScreen() ?? panic("no canvas is on screen");
  const middle = { x: AMONG_CARDS.x + 700, y: AMONG_CARDS.y + 500 };
  const card = newTextCard("新的", middle, store.state().canvas);
  const changes = await changesIn(async () => {
    store.send({ type: "addText", card, time: 0 });
    await expect.poll(() => canvasSnapshot().writing?.card).toBe("新的");
    await userEvent.keyboard("一二三{Enter}四");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => canvasSnapshot().writing).toBeUndefined();
  });
  expect(canvasSnapshot().canUndo).toBe(true);
  expect(new Set(changes)).toEqual(new Set(["added card 新的", "changed card 新的"]));
});

describe("dragging on the big canvas", () => {
  /** A card all in sight, near the middle. */
  const inSight = (): string => {
    const { cards, pane } = canvasSnapshot();
    const middle = { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 };
    const [nearest] = cards.toSorted(
      (a, b) => distance(middleOfRect(a.rect), middle) - distance(middleOfRect(b.rect), middle),
    );
    return nearest?.id ?? panic("no card in sight");
  };
  /** The cards, and the edges at them, `changes` tell of. */
  const cardsIn = (changes: readonly string[]) =>
    new Set(changes.filter((change) => change.includes(" card ")));

  /** The lines drawn, and whether each goes to the card `id`. */
  const linesAt = (id: string) =>
    Array.from(canvasLayer().querySelectorAll<SVGElement>("[data-edge]"), (edge) => ({
      edge: edge.dataset["edge"] ?? "",
      atIt: edge.dataset["from"] === id || edge.dataset["to"] === id,
      line: edge.querySelector("path")?.getAttribute("d"),
    }));

  test("one card changes nothing of any other, on the way and once let go", async () => {
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const id = inSight();
    const before = new Map(linesAt(id).map(({ edge, line }) => [edge, line]));
    const { x, y } = middleOf(id);
    const onWay = await changesIn(async () => {
      await mouse.down(x, y);
      await mouse.move(x + 40, y + 30, 10);
      await expect.poll(() => canvasSnapshot().gesture).toBe("moving");
    });
    expect([...cardsIn(onWay)]).toEqual([`changed card ${id}`]);
    // Only the lines to it follow it.
    for (const { edge, atIt, line } of linesAt(id)) {
      expect(line !== before.get(edge)).toBe(atIt);
    }
    const letGo = await changesIn(async () => {
      await mouse.up(x + 40, y + 30);
      await expect.poll(() => canvasSnapshot().canUndo).toBe(true);
    });
    expect([...cardsIn(letGo)]).toEqual([`changed card ${id}`]);
    const undone = await changesIn(async () => {
      await userEvent.keyboard("{Control>}z{/Control}");
      await expect.poll(() => canvasSnapshot().canUndo).toBe(false);
    });
    expect([...cardsIn(undone)]).toEqual([`changed card ${id}`]);
  });

  test("drawing an edge changes nothing of any card, group or edge on the way, and adds itself", async () => {
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const id = inSight();
    const { x, y } = middleOf(id);
    const other =
      canvasSnapshot().cards.find((each) => each.id !== id && each.rect.x > x) ??
      panic("no other card in sight");
    await mouse.move(x, y);
    await settled();
    const dot =
      canvasSnapshot().dots.find((each) => each.which === "right") ?? panic("no dot to drag");
    const to = middleOfRect(other.rect);
    const onWay = await changesIn(async () => {
      await mouse.down(dot.at.x, dot.at.y);
      await mouse.move(to.x, to.y, 10);
      await expect.poll(() => canvasSnapshot().drag?.target).toBeDefined();
    });
    expect(onWay).toEqual([]);
    const letGo = await changesIn(async () => {
      await mouse.up(to.x, to.y);
      await expect.poll(() => canvasSnapshot().canUndo).toBe(true);
    });
    const [made = ""] = canvasSnapshot().selected;
    expect(letGo).toEqual([`added edge ${made}`]);
  });

  test("a group by its name changes only itself, the cards of it that are drawn and their lines", async () => {
    const { id: group, at } = await openAtBigGroup("散步與城市", 0.5);
    const { x, y } = at;
    const others = canvasSnapshot().groups.filter(({ id }) => id !== group);
    const onWay = await changesIn(async () => {
      await mouse.down(x, y);
      await mouse.move(x + 20, y + 10, 5);
      await expect.poll(() => canvasSnapshot().gesture).toBe("moving");
    });
    const dragged = new Set(canvasSnapshot().drag?.ids);
    await mouse.up(x + 20, y + 10);
    expect(dragged.size).toBeGreaterThan(100);
    expect(cardsIn(onWay).size).toBeGreaterThan(0);
    for (const change of cardsIn(onWay)) expect(dragged).toContain(change.split(" ").at(-1));
    for (const { id } of others) expect(onWay).not.toContain(`changed group ${id}`);
  });

  test("a note from the sidebar changes nothing on the way, and only adds its card", async () => {
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    await userEvent.click(page.getByRole("button", { name: "最近修改" }));
    const row = document.querySelector("[data-note-path]") ?? panic("no note in the sidebar");
    const { x, y } = middleOfRect(row.getBoundingClientRect());
    const { pane } = canvasSnapshot();
    const to = { x: pane.x + pane.width / 2, y: pane.y + pane.height / 2 };
    const onWay = await changesIn(async () => {
      await mouse.down(x, y);
      await mouse.move(to.x, to.y, 10);
      await expect.poll(() => canvasSnapshot().drag?.accepted).toBe(true);
    });
    expect(onWay).toEqual([]);
    const letGo = await changesIn(async () => {
      await mouse.up(to.x, to.y);
      await expect.poll(() => canvasSnapshot().canUndo).toBe(true);
    });
    const [id = ""] = canvasSnapshot().selected;
    expect(letGo).toContain(`added card ${id}`);
    expect(letGo.filter((change) => !change.endsWith(` card ${id}`))).toEqual([]);
  });

  test("choosing a note to add changes nothing until it is chosen", async () => {
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const changes = await changesIn(async () => {
      await runInPalette("Canvas：加入筆記…");
      await expect.poll(() => canvasSnapshot().addNote.open).toBe(true);
      await userEvent.keyboard("散步");
      await expect.poll(() => canvasSnapshot().addNote.found.length).toBeGreaterThan(0);
    });
    expect(changes).toEqual([]);
    const { addNote } = canvasSnapshot();
    expect(addNote.found.every(({ where }) => where === "已在 Canvas 上")).toBe(true);
  });

  test("a group's worth of cards changes only those of them that are drawn", async () => {
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const chosen = bigCards("散步與城市");
    paneOnScreen()?.store.send({ type: "select", ids: chosen });
    await settled();
    const drawn = document.querySelectorAll("[data-card]").length;
    const { x, y } = middleOf(inSight());
    const changes = await changesIn(async () => {
      await mouse.down(x, y);
      await mouse.move(x + 20, y + 10, 5);
      await expect.poll(() => canvasSnapshot().gesture).toBe("moving");
    });
    await mouse.up(x + 20, y + 10);
    expect(cardsIn(changes).size).toBeGreaterThan(5);
    expect(cardsIn(changes).size).toBeLessThanOrEqual(drawn + 5);
  });
});
