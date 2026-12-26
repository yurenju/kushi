// What the tests of a canvas (白板) share: opening one, and what is where on
// it; and the big canvas, the same places to look at as in `pnpm dev`, and a
// small one that has only what lies around one of them.
import { expect } from "vitest";
import { page } from "vitest/browser";
import {
  BIG_CANVAS_PATH,
  bigCanvas,
  type Canvas,
  type CanvasNode,
  nodesIn,
  parseCanvas,
  type Point,
  type Rect,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import { createMemoryVault, type MemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { solidPng } from "../editor/view/solid-png.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { fakeVaultSource } from "../adapters/fake-vault-source.ts";
import { keepCanvasPlace } from "./canvas/canvas-places.ts";
import {
  canvasSnapshot,
  type CardShown,
  cardsLoaded,
  rectInClient,
  settled,
} from "./canvas/snapshot.ts";
import { renderApp, showFileTreeIn } from "./testing.tsx";

/** Where `vaultWith` has its canvas. */
export const BOARD_PATH = "圖/板.canvas";

type Files = Parameters<typeof createMemoryVault>[0]["files"];

/** A vault with `canvas`, what its file holds or the text of it, at `BOARD_PATH`, and `files`. */
export const vaultWith = (canvas: object | string, files: Files = {}): MemoryVault =>
  createMemoryVault({
    name: "筆記庫",
    files: {
      [BOARD_PATH]: typeof canvas === "string" ? canvas : JSON.stringify(canvas),
      ...files,
    },
  });

/** The canvas on screen, for a screen reader and the keys. */
export const pane = () => page.getByRole("region", { name: /^Canvas/ });

/**
 * Opens the canvas at `path` in `vault`, at `place` if one is given, and
 * waits until it is still. Its clock moves only when told.
 */
export const openCanvas = async (
  vault: MemoryVault,
  { path = BOARD_PATH, place }: { readonly path?: string; readonly place?: View | undefined } = {},
) => {
  // Its rows read nothing, as the note list's would.
  showFileTreeIn(vault.name);
  if (place !== undefined) keepCanvasPlace(vault.name, notePath(path), place);
  const clock = createManualClock();
  const source = fakeVaultSource({ start: { _tag: "Ready", vault } });
  const { router } = await renderApp(`/n/${path}`, source, { clock });
  await expect.element(pane()).toBeVisible();
  await settled();
  return { vault, router, clock };
};

/** The card `id` as the snapshot has it; it is in sight. */
export const card = (id: string): CardShown =>
  canvasSnapshot().cards.find((each) => each.id === id) ?? panic(`no card ${id} in sight`);

export const middleOfRect = ({ x, y, width, height }: Rect): Point => ({
  x: x + width / 2,
  y: y + height / 2,
});

/** Where the middle of the card or the group `id` is in the window. */
export const middleOf = (id: string): Point => middleOfRect(rectInClient(id));

/** Pastes `images` where the focus is, as the browser tells of them. */
export const paste = (...images: readonly File[]): ClipboardEvent => {
  const clipboardData = new DataTransfer();
  for (const image of images) clipboardData.items.add(image);
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
  // Firefox takes no files from the constructor's.
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
};
/** An image as the browser names one on the clipboard. */
export const screenshot = (width = 800, height = 400) =>
  new File([solidPng(width, height, [200, 120, 80])], "image.png", { type: "image/png" });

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
  await openCanvas(vault, { path: BIG_CANVAS_PATH, place: view });
  await cardsLoaded(...canvasSnapshot().cards.map(({ id }) => id));
};

/** The element what lies on the canvas is in. */
export const canvasLayer = (): Element =>
  document.querySelector(".canvas-layer") ?? panic("no canvas is on screen");

/** The ids of the cards in the group `name` of the big canvas. */
export const bigCards = (name: string): readonly string[] =>
  parsed(bigCanvas().text).nodes.flatMap((node) =>
    node.kind === "file" && node.file.includes(`/${name}/`) ? [node.id] : [],
  );

/** The group `name` of the big canvas. */
const bigGroup = (name: string): CanvasNode =>
  parsed(bigCanvas().text).nodes.find((node) => node.kind === "group" && node.label === name) ??
  panic(`the big canvas has no group ${name}`);

/** Opens the big canvas at `zoom` with the start of its group `name` in sight; gives its id, and where its name is in the window. */
export const openAtBigGroup = async (name: string, zoom: number) => {
  const { id, rect } = bigGroup(name);
  await openBigCanvas({ x: rect.x - 100 / zoom, y: rect.y - 100 / zoom, zoom });
  const label =
    document.querySelector(`[data-name-of="${CSS.escape(id)}"]`) ?? panic("its name is not shown");
  return { id, at: middleOfRect(label.getBoundingClientRect()) };
};
