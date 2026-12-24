/**
 * What a canvas (白板) shows, read back from its DOM, and whether that is
 * what its model says: for tests and for agents under `pnpm dev`
 * (docs/agents/testing.md). A production build has none of it
 * (scripts/verify-dist.ts checks).
 */
import {
  type Card,
  type Gesture,
  isCard,
  nodeById,
  type Point,
  type Rect,
  rectToScreen,
  toScreen,
  touches,
} from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { CardContent } from "./canvas-files.ts";
import { type PaneOnScreen, paneOnScreen } from "./canvas-on-screen.ts";

/** A card (卡片) in sight, as it is on screen. */
export type CardShown = {
  readonly id: string;
  readonly kind: Card["kind"];
  /** Its accessible name. */
  readonly name: string;
  /** In the window, as `getBoundingClientRect` counts. */
  readonly rect: Rect;
  readonly selected: boolean;
  readonly content: CardContent;
};

/** A group (群組) in sight. */
export type GroupShown = { readonly id: string; readonly name: string; readonly rect: Rect };

/** An edge (連線) in sight, the ids of what it is between, and which ends have an arrow drawn. */
export type EdgeShown = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly arrows: readonly ("from" | "to")[];
};

export type CanvasSnapshot = {
  /** The canvas point at the pane's top left corner, and the zoom, as drawn. */
  readonly view: { readonly x: number; readonly y: number; readonly zoom: number };
  /** Where the canvas is in the window. */
  readonly pane: Rect;
  /** What cards show at this zoom: always their content, until there are levels of detail (#521). */
  readonly detail: string;
  /** Whether nothing is moving by itself: no animation, no redraw to come. */
  readonly settled: boolean;
  /** What the pointer or the fingers are doing. */
  readonly gesture: Gesture["kind"];
  /** Those in sight, from the bottom to the top. */
  readonly cards: readonly CardShown[];
  readonly groups: readonly GroupShown[];
  readonly edges: readonly EdgeShown[];
  /** The zoom the bar at the bottom left says. */
  readonly zoomShown: string;
};

const pane = (): PaneOnScreen => paneOnScreen() ?? panic("no canvas is on screen");

const rectOf = (element: Element): Rect => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

const found = (root: Element, selector: string): readonly HTMLElement[] =>
  Array.from(root.querySelectorAll<HTMLElement>(selector));

/** The view the layer is drawn at, from its transform. */
const viewDrawn = ({ element }: PaneOnScreen): CanvasSnapshot["view"] => {
  const layer = element.querySelector(".canvas-layer") ?? panic("the canvas has no layer");
  const { a, e, f } = new DOMMatrix(getComputedStyle(layer).transform);
  // Never -0, which reads as another number.
  return { x: 0 - e / a, y: 0 - f / a, zoom: a };
};

const CONTENTS: readonly CardContent[] = [
  "unread",
  "loading",
  "shown",
  "offline",
  "missing",
  "failed",
];
const KINDS: readonly Card["kind"][] = ["text", "file", "link"];
const GESTURES: readonly Gesture["kind"][] = ["idle", "pressed", "panning", "pinching"];

/** The one of `known` an attribute says. */
const said = <Known extends string>(known: readonly Known[], value: string | undefined): Known =>
  known.find((each) => each === value) ?? panic(`the canvas says ${value}, which is nothing`);

const cardShown = (element: HTMLElement): CardShown => ({
  id: element.dataset["card"] ?? "",
  kind: said(KINDS, element.dataset["kind"]),
  name: element.ariaLabel ?? "",
  rect: rectOf(element),
  selected: element.dataset["selected"] === "true",
  content: said(CONTENTS, element.dataset["content"]),
});

const groupShown = (element: HTMLElement): GroupShown => ({
  id: element.dataset["group"] ?? "",
  name: element.ariaLabel ?? "",
  rect: rectOf(element),
});

const edgeShown = (root: Element, element: HTMLElement): EdgeShown => {
  const { edge = "", from = "", to = "" } = element.dataset;
  return {
    id: edge,
    from,
    to,
    label:
      found(root, "[data-label-of]").find((label) => label.dataset["labelOf"] === edge)
        ?.textContent ?? "",
    arrows: found(element, "[data-end]").map((arrow) =>
      said(["from", "to"] as const, arrow.dataset["end"]),
    ),
  };
};

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

/** The canvas on screen as it is now. Panics when there is none. */
export const canvasSnapshot = (): CanvasSnapshot => {
  const shown = pane();
  const { element, store } = shown;
  const box = rectOf(element);
  const inSight = (each: Element) => touches(rectOf(each), box);
  const view = viewDrawn(shown);
  const state = store.state();
  const drawn = toScreen(view, { x: 0, y: 0 });
  const meant = toScreen(state.view, { x: 0, y: 0 });
  return {
    view,
    pane: box,
    detail: element.dataset["detail"] ?? "",
    settled: state.flight === undefined && near(drawn.x, meant.x) && near(drawn.y, meant.y),
    gesture: said(GESTURES, element.dataset["gesture"]),
    cards: found(element, "[data-card]").filter(inSight).map(cardShown),
    groups: found(element, "[data-group]").filter(inSight).map(groupShown),
    edges: found(element, "[data-edge]")
      .filter(inSight)
      .map((edge) => edgeShown(element, edge)),
    zoomShown: element.parentElement?.querySelector(".canvas-zoom-level")?.textContent ?? "",
  };
};

/** Resolves once no animation goes on and what it came to is drawn. Reading files is not waited for (`cardsLoaded`). */
export const settled = async (): Promise<void> => {
  const { store } = pane();
  do {
    await store.still();
    // The frame after it is drawn from the state as it is now.
    if (document.visibilityState === "visible") {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  } while (store.state().flight !== undefined);
};

/** Resolves once the cards of these ids show what they are to show, or why they cannot. */
export const cardsLoaded = (...ids: readonly string[]): Promise<void> => {
  const { element } = pane();
  const loaded = () =>
    ids.every((id) => {
      const content = found(element, "[data-card]").find((card) => card.dataset["card"] === id)
        ?.dataset["content"];
      return content !== undefined && content !== "loading";
    });
  return new Promise((resolve) => {
    if (loaded()) {
      resolve();
      return;
    }
    const observer = new MutationObserver(() => {
      if (!loaded()) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(element, { attributes: true, childList: true, subtree: true });
  });
};

/** Where a canvas point is in the window now. */
export const toClient = (point: Point): Point => {
  const { element, store } = pane();
  const { x, y } = rectOf(element);
  const at = toScreen(store.state().view, point);
  return { x: x + at.x, y: y + at.y };
};

/** Where the card or the group `id` is to be in the window now, in sight or not. */
export const rectInClient = (id: string): Rect => {
  const { element, store } = pane();
  const { canvas, view } = store.state();
  const node = nodeById(canvas, id) ?? panic("no card or group has this id");
  const { x, y } = rectOf(element);
  const at = rectToScreen(view, node.rect);
  return { ...at, x: x + at.x, y: y + at.y };
};

/** One thing on screen that is not as the model has it. */
export type CanvasMismatch = {
  readonly what: string;
  readonly expected: unknown;
  readonly shown: unknown;
};

const roughly = ({ x, y, width, height }: Rect) =>
  [x, y, width, height].map((each) => Math.round(each)).join(" ");

const sameRect = (a: Rect, b: Rect): boolean =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

/**
 * How the canvas on screen is not what its model says: what lies on it, in
 * which order, where, and what is selected. None when it all agrees, and
 * when no canvas is on screen.
 */
export const checkCanvas = (): readonly CanvasMismatch[] => {
  const shown = paneOnScreen();
  if (shown === undefined || !shown.element.isConnected) return [];
  const { element, store } = shown;
  const { canvas, selected, gesture } = store.state();
  const mismatches: CanvasMismatch[] = [];
  const compare = (what: string, expected: unknown, actual: unknown) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      mismatches.push({ what, expected, shown: actual });
    }
  };
  const elements = found(element, "[data-card], [data-group]");
  const idOf = ({ dataset }: HTMLElement) => dataset["card"] ?? dataset["group"] ?? "";
  compare(
    "the cards and groups, from the bottom up",
    canvas.nodes.map(({ id }) => id),
    elements.map(idOf),
  );
  compare(
    "the edges",
    canvas.edges.map(({ id }) => id),
    found(element, "[data-edge]").map(({ dataset }) => dataset["edge"]),
  );
  compare("the gesture", gesture.kind, element.dataset["gesture"]);
  for (const each of elements) {
    const node = nodeById(canvas, idOf(each));
    if (node === undefined) continue;
    const expected = rectInClient(node.id);
    const actual = rectOf(each);
    if (!sameRect(expected, actual)) {
      compare(`where ${node.id} is`, roughly(expected), `${roughly(actual)} (in pixels)`);
    }
    if (isCard(node)) {
      const says = each.dataset["selected"] === "true";
      compare(`whether ${node.id} is selected`, selected.includes(node.id), says);
    }
  }
  return mismatches;
};

/** What `checkCanvas` found, to read; "" for nothing. */
export const canvasMismatchText = (mismatches: readonly CanvasMismatch[]): string =>
  mismatches
    .map(
      ({ what, expected, shown }) =>
        `the canvas on screen is not its model: ${what}: expected ${JSON.stringify(expected)}, shown ${JSON.stringify(shown)}`,
    )
    .join("\n");
