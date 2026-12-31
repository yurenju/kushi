import { afterEach, beforeEach, describe, expect, test } from "vitest";
import {
  type CanvasEvent,
  contains,
  type DetailLevel,
  documentText,
  type EditingKey,
  newTextCard,
  openDocument,
} from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { p95, SAMPLES, settle, traced, WARM_UP } from "../editor/view/performance-testing.ts";
import { inChromium, mouse, showMotion } from "../editor/view/testing.ts";
import {
  AMONG_CARDS,
  bigCards,
  middleOf,
  openAtBigGroup,
  openBigCanvas,
} from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { showOnComputer, unmountApps } from "./testing.tsx";

// The timing gate of the big canvas (白板), over a thousand cards: at every
// level of detail, and from one to the next, a step's p95 stays under 50ms.
// As with the editor's (editor.perf.test.ts), the limit only catches a
// catastrophic regression; that a step does not cost more on a big canvas is
// for canvas.dom-changes.test.ts.

const LIMIT_MS = 50;

beforeEach(() => showMotion({ slowly: false }));
afterEach(unmountApps);

type Turn = { readonly deltaX?: number; readonly deltaY?: number; readonly ctrlKey?: boolean };

/** How long the main thread is busy with a turn of the wheel: until React drew what it changed and it is laid out. */
const workOf = async (turn: Turn): Promise<number> => {
  const { element } = paneOnScreen() ?? panic("no canvas is on screen");
  const { x, y, width, height } = element.getBoundingClientRect();
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    clientX: x + width / 2,
    clientY: y + height / 2,
    ...turn,
  });
  const started = performance.now();
  element.dispatchEvent(event);
  // React draws it in a microtask.
  await Promise.resolve();
  await Promise.resolve();
  document.body.getBoundingClientRect();
  return performance.now() - started;
};

/** How long the main thread is busy with a move of the pointer that is down on the canvas. */
const dragWork = async (type: string, x: number, y: number): Promise<number> => {
  const { element } = paneOnScreen() ?? panic("no canvas is on screen");
  const started = performance.now();
  element.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: x,
      clientY: y,
    }),
  );
  await Promise.resolve();
  await Promise.resolve();
  document.body.getBoundingClientRect();
  return performance.now() - started;
};

/** The p95 of a step's work, `turns` taken one after another, over and over, and the levels it was at after each. */
const stepping = async (turns: readonly Turn[]) => {
  const levels = new Set<DetailLevel>();
  const run = async (count: number) => {
    const samples: number[] = [];
    for (let index = 0; index < count; index += 1) {
      samples.push(await workOf(turns[index % turns.length] ?? {}));
      await settle();
      levels.add(canvasSnapshot().detail);
    }
    return samples;
  };
  await run(WARM_UP);
  const samples = await traced(() => run(SAMPLES));
  await settled();
  return { work: p95(samples), levels: [...levels].toSorted() };
};

const there = Array.from({ length: 5 }, () => ({ deltaX: 150, deltaY: 60 }));
const MOVING = [
  ...there,
  ...there.map(({ deltaX, deltaY }) => ({ deltaX: -deltaX, deltaY: -deltaY })),
];
const zooming = (deltaY: number): readonly Turn[] => [
  { deltaY, ctrlKey: true },
  { deltaY: -deltaY, ctrlKey: true },
];

describe.runIf(inChromium)("on the big canvas, a step's p95 is under 50ms", () => {
  test.each<[string, number, readonly Turn[], readonly DetailLevel[]]>([
    ["moving over the content of cards", 0.5, MOVING, ["content"]],
    ["moving over their names", 0.2, MOVING, ["names"]],
    ["moving over blocks", 0.02, MOVING, ["blocks"]],
    ["zooming content", 0.7, zooming(20), ["content"]],
    ["zooming names", 0.3, zooming(20), ["names"]],
    ["zooming blocks", 0.05, zooming(20), ["blocks"]],
    ["from content to names and back", 0.5, zooming(40), ["content", "names"]],
    ["from names to blocks and back", 0.2, zooming(40), ["blocks", "names"]],
  ])("%s", async (_, zoom, turns, at) => {
    await openBigCanvas({ ...AMONG_CARDS, zoom });
    const { work, levels } = await stepping(turns);
    expect(levels).toEqual(at);
    expect(work).toBeLessThan(LIMIT_MS);
  });
});

describe.runIf(inChromium)(
  "on the big canvas, a move of a drag has its p95 under the limit",
  () => {
    // The release writes the change into the document, once.
    const RELEASE_LIMIT_MS = 200;

    // With 175 cards most of a move is React's development build drawing all of them, a median of about 15ms.
    const MANY_LIMIT_MS = 2 * LIMIT_MS;

    test.each<[string, number, number, number]>([
      ["one card", 0.5, 1, LIMIT_MS],
      ["a group of 175 cards", 0.5, 175, MANY_LIMIT_MS],
      ["a group of 175 cards, as names", 0.2, 175, MANY_LIMIT_MS],
      ["a group of 175 cards, as blocks", 0.05, 175, MANY_LIMIT_MS],
    ])("%s", async (_, zoom, count, limit) => {
      // Nothing is dragged in the phone layout.
      await showOnComputer();
      await openBigCanvas({ ...AMONG_CARDS, zoom });
      const { store, element } = paneOnScreen() ?? panic("no canvas is on screen");
      const pane = element.getBoundingClientRect();
      const chosen = bigCards("散步與城市").slice(0, count);
      const [seen] =
        canvasSnapshot().detail === "blocks" ? canvasSnapshot().blocks : canvasSnapshot().cards;
      const first = seen?.id ?? panic("no card in sight");
      const ids = count === 1 ? [first] : chosen;
      store.send({ type: "select", ids });
      await settled();
      const from = middleOf(ids.find((id) => contains(pane, middleOf(id))) ?? first);
      // The real mouse presses; only what comes of its moves is timed, on events with its pointer's id.
      await mouse.down(from.x, from.y);
      const run = async (moves: number) => {
        const samples: number[] = [];
        for (let index = 0; index < moves; index += 1) {
          samples.push(await dragWork("pointermove", from.x + 20 + (index % 40), from.y + 10));
          await settle();
        }
        return samples;
      };
      await run(WARM_UP);
      expect(canvasSnapshot().drag?.ids).toHaveLength(count);
      const samples = await traced(() => run(SAMPLES));
      const release = await dragWork("pointerup", from.x + 30, from.y + 10);
      await mouse.up(from.x + 30, from.y + 10);
      expect(store.state().editing?.undos).toHaveLength(1);
      expect(p95(samples)).toBeLessThan(limit);
      expect(release).toBeLessThan(RELEASE_LIMIT_MS);
    });
  },
);

describe.runIf(inChromium)("on the big canvas, among all its edges and groups", () => {
  /** The p95 of a move of the pointer to each of 40 places around `at`. */
  const movingAround = async (at: { readonly x: number; readonly y: number }) => {
    const run = async (moves: number) => {
      const samples: number[] = [];
      for (let index = 0; index < moves; index += 1) {
        samples.push(await dragWork("pointermove", at.x + 20 + (index % 40), at.y + (index % 40)));
        await settle();
      }
      return samples;
    };
    await run(WARM_UP);
    return p95(await traced(() => run(SAMPLES)));
  };

  test.each([0.5, 0.2, 0.02])("the mouse over it, at a zoom of %d", async (zoom) => {
    await showOnComputer();
    await openBigCanvas({ ...AMONG_CARDS, zoom });
    const { x, y, width, height } = canvasSnapshot().pane;
    expect(await movingAround({ x: x + width / 2, y: y + height / 2 })).toBeLessThan(LIMIT_MS);
  });

  test("an edge being drawn", async () => {
    await showOnComputer();
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const { x, y, width, height } = canvasSnapshot().pane;
    await mouse.move(x + width / 2, y + height / 2);
    const [first] = canvasSnapshot().cards.filter(({ rect }) =>
      contains({ x: x + 60, y: y + 60, width: width - 120, height: height - 120 }, rect),
    );
    const from = middleOf(first?.id ?? panic("no card in sight"));
    await mouse.move(from.x, from.y);
    await settled();
    const [dot] = canvasSnapshot().dots;
    if (dot === undefined) panic("no dot to drag");
    await mouse.down(dot.at.x, dot.at.y);
    const work = await movingAround(from);
    expect(canvasSnapshot().drag?.kind).toBe("connecting");
    await mouse.up(dot.at.x, dot.at.y);
    expect(work).toBeLessThan(LIMIT_MS);
  });

  test.each<[string, number]>([
    ["with their content", 0.5],
    ["as blocks", 0.03],
  ])("a group of 175 cards by its name, %s", async (_, zoom) => {
    await showOnComputer();
    const { at } = await openAtBigGroup("散步與城市", zoom);
    await mouse.down(at.x, at.y);
    const work = await movingAround(at);
    expect(canvasSnapshot().drag?.ids.length).toBeGreaterThanOrEqual(175);
    const release = await dragWork("pointerup", at.x + 30, at.y + 10);
    await mouse.up(at.x + 30, at.y + 10);
    // As with that many cards selected.
    expect(work).toBeLessThan(2 * LIMIT_MS);
    expect(release).toBeLessThan(200);
  });
});

test.runIf(inChromium)(
  "on the big canvas, a key typed in a card has its p95 under 50ms",
  async () => {
    await showOnComputer();
    await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
    const { store, editor } = paneOnScreen() ?? panic("no canvas is on screen");
    const card = newTextCard("新的", { x: -20_000, y: -17_000 }, store.state().canvas);
    store.send({ type: "addText", card, time: 0 });
    await settled();
    const { element, text } = editor() ?? panic("no card is written in");
    const typeWork = async (): Promise<number> => {
      const started = performance.now();
      element.dispatchEvent(
        new InputEvent("beforeinput", {
          bubbles: true,
          cancelable: true,
          inputType: "insertText",
          data: "字",
        }),
      );
      await Promise.resolve();
      await Promise.resolve();
      document.body.getBoundingClientRect();
      return performance.now() - started;
    };
    const run = async (keys: number) => {
      const samples: number[] = [];
      for (let index = 0; index < keys; index += 1) {
        samples.push(await typeWork());
        await settle();
      }
      return samples;
    };
    await run(WARM_UP);
    const samples = await traced(() => run(SAMPLES));
    expect(text()).toHaveLength(WARM_UP + SAMPLES);
    expect(store.state().editing?.undos).toHaveLength(1);
    expect(p95(samples)).toBeLessThan(LIMIT_MS);
  },
);

describe.runIf(inChromium)(
  "on the big canvas, an edit of all of it takes the model under 50ms",
  () => {
    const key = (name: EditingKey | "right", time: number): CanvasEvent => ({
      type: "key",
      key: name,
      card: undefined,
      time,
      held: { command: false, shift: false, alt: false },
    });

    const editAll = async () => {
      await showOnComputer();
      await openBigCanvas({ ...AMONG_CARDS, zoom: 0.5 });
      const { store } = paneOnScreen() ?? panic("no canvas is on screen");
      // Without what React draws of it.
      const timed = (event: CanvasEvent): number => {
        const started = performance.now();
        store.send(event);
        return performance.now() - started;
      };
      /** The file written anew by another app: nothing can be undone by the document there was. */
      const rewriteElsewhere = () => {
        const { document } = store.state().editing ?? panic("it is not edited");
        const again = openDocument(JSON.stringify(JSON.parse(documentText(document)), null, 1));
        const read = again._tag === "Ok" ? again.value : panic("it is no canvas");
        store.send({ type: "canvas", canvas: read.canvas, document: read });
      };
      store.send(key("selectAll", 0));
      const count = store.state().canvas.nodes.length;
      return { store, timed, rewriteElsewhere, count };
    };

    test("moved by an arrow key held down, and undone after another app wrote it", async () => {
      const { store, timed, rewriteElsewhere } = await editAll();
      const presses: number[] = [];
      for (let press = 0; press < WARM_UP + SAMPLES; press += 1) {
        const took = timed(key("right", press * 100));
        if (press >= WARM_UP) presses.push(took);
        await settle();
      }
      expect(store.state().editing?.undos).toHaveLength(1);
      rewriteElsewhere();
      const undo = timed(key("undo", 0));
      expect(store.state().editing?.redos).toHaveLength(1);
      expect(p95(presses)).toBeLessThan(LIMIT_MS);
      expect(undo).toBeLessThan(LIMIT_MS);
    });

    test("removed, and undone after another app wrote it", async () => {
      const { store, timed, rewriteElsewhere, count } = await editAll();
      const remove = timed(key("remove", 0));
      expect(store.state().canvas.nodes).toHaveLength(0);
      rewriteElsewhere();
      const undo = timed(key("undo", 0));
      expect(store.state().canvas.nodes).toHaveLength(count);
      expect(remove).toBeLessThan(LIMIT_MS);
      expect(undo).toBeLessThan(LIMIT_MS);
    });
  },
);
