import { afterEach, describe, expect, test } from "vitest";
import type { DetailLevel } from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { p95, SAMPLES, settle, traced, WARM_UP } from "../editor/view/performance-testing.ts";
import { inChromium } from "../editor/view/testing.ts";
import { AMONG_CARDS, openBigCanvas } from "./canvas-testing.ts";
import { paneOnScreen } from "./canvas/canvas-on-screen.ts";
import { canvasSnapshot, settled } from "./canvas/snapshot.ts";
import { unmountApps } from "./testing.tsx";

// The timing gate of the big canvas (白板), over a thousand cards: at every
// level of detail, and from one to the next, a step's p95 stays under 50ms.
// As with the editor's (editor.perf.test.ts), the limit only catches a
// catastrophic regression; that a step does not cost more on a big canvas is
// for canvas.dom-changes.test.ts.

const LIMIT_MS = 50;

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
