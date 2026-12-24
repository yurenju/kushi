// The big canvas (白板) in tests: the same places to look at as in
// `pnpm dev`, and a small canvas that has only what lies around one of them.
import { expect } from "vitest";
import { page } from "vitest/browser";
import {
  BIG_CANVAS_PATH,
  bigCanvas,
  type Canvas,
  nodesIn,
  parseCanvas,
  type Rect,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { keepCanvasPlace } from "./canvas/canvas-places.ts";
import { canvasSnapshot, cardsLoaded, settled } from "./canvas/snapshot.ts";
import { renderApp, showFileTreeIn } from "./testing.tsx";

/** Where cards are close together, in the first group of the big canvas. */
export const AMONG_CARDS = { x: -20_500, y: -17_500 };

/** The canvas file `text` with only the nodes `keep` has, and the edges between them. */
const onlyWith = (text: string, keep: ReadonlySet<unknown>): string => {
  const file: unknown = JSON.parse(text);
  const listed = (name: string) => {
    const items = isRecord(file) ? file[name] : undefined;
    return Array.isArray(items) ? items.filter(isRecord) : [];
  };
  return JSON.stringify({
    nodes: listed("nodes").filter(({ id }) => keep.has(id)),
    edges: listed("edges").filter(({ fromNode, toNode }) => keep.has(fromNode) && keep.has(toNode)),
  });
};

const parsed = (text: string): Canvas => {
  const canvas = parseCanvas(text);
  return canvas._tag === "Ok" ? canvas.value : panic("the big canvas is not one");
};

/** The big canvas, or with `around` only what lies in that part of it, in an open vault with its notes. */
export const openBigCanvas = async (view: View, around?: Rect): Promise<void> => {
  const { text, notes } = bigCanvas();
  const shown =
    around === undefined
      ? text
      : onlyWith(text, new Set(nodesIn(parsed(text), around).map(({ id }) => id)));
  const vault = createMemoryVault({
    name: "筆記庫",
    files: {
      [BIG_CANVAS_PATH]: shown,
      ...Object.fromEntries(notes.map((note) => [note.path, note.text])),
    },
  });
  // The note list would read notes too.
  showFileTreeIn(vault.name);
  keepCanvasPlace(vault.name, notePath(BIG_CANVAS_PATH), view);
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  await renderApp(`/n/${BIG_CANVAS_PATH}`, source, { clock: createManualClock() });
  await expect.element(page.getByRole("region", { name: /^白板/ })).toBeVisible();
  await settled();
  await cardsLoaded(...canvasSnapshot().cards.map(({ id }) => id));
};

/** The element what lies on the canvas is in. */
export const canvasLayer = (): Element =>
  document.querySelector(".canvas-layer") ?? panic("no canvas is on screen");
