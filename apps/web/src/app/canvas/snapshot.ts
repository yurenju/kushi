/**
 * What a canvas (白板) shows, read back from its DOM, and whether that is
 * what its model says: for tests and for agents under `pnpm dev`
 * (docs/agents/testing.md). A production build has none of it
 * (scripts/verify-dist.ts checks).
 */
import {
  type Allowed,
  type Block,
  blocksOf,
  type CanvasColor,
  type Card,
  cardById,
  type DetailLevel,
  type DragKind,
  dotsShown,
  edgeById,
  type Extending,
  extendedLine,
  findablesIn,
  type Gesture,
  handlesShown,
  isDragging,
  nodeById,
  placeOf,
  type Point,
  type Rect,
  rectToScreen,
  type Side,
  SIDES,
  toScreen,
  touches,
} from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import {
  checkConsistency,
  type EditorSnapshot,
  formatMismatches,
  snapshotOf,
} from "../../editor/view/snapshot.ts";
import type { CardContent } from "./canvas-files.ts";
import { type PaneOnScreen, paneOnScreen, panesOnScreen } from "./canvas-on-screen.ts";
import { curve, drawnEdges } from "./canvas-edges.tsx";
import { edgesNear, nodesDrawn } from "./drawn-part.ts";
import { cardLabel } from "./card-label.ts";
import { whereOf } from "./find-card.tsx";

/** A card (卡片) in sight, as it is on screen; one drawn only as a block of colour is in `blocks`. */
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
type GroupShown = {
  readonly id: string;
  readonly name: string;
  readonly rect: Rect;
  readonly selected: boolean;
};

/** A drag that does something to the canvas, in progress (`CanvasState.preview`). */
type DragShown = {
  readonly kind: DragKind;
  /** The cards and groups dragged. */
  readonly ids: readonly string[];
  /** Where each of them would be let go, on the canvas: those near what is in sight are drawn there. */
  readonly rects: readonly { readonly id: string; readonly rect: Rect }[];
  /** The area being selected, on the canvas, as it is drawn. */
  readonly area?: Rect;
  /** The file being added, and where its preview is drawn in the window. */
  readonly adds?: { readonly file: string; readonly rect: Rect };
  /** What it would be let go on; undefined for the canvas itself. */
  readonly target?: string;
  /** The edge being drawn, or taken elsewhere, as drawn on the canvas, and what it is shown to join. */
  readonly line?: {
    /** As the `d` of its path says it, on the canvas. */
    readonly path: string;
    /** The outlined card or group, and the side marked on it; undefined while it goes to the pointer. */
    readonly joins: { readonly node: string; readonly side: Side } | undefined;
  };
  /** Whether letting go now would do anything: not outside the canvas. */
  readonly accepted: boolean;
};

/** One of a few of which one at most is chosen, by its name. */
type ChoiceShown = { readonly name: string; readonly chosen: boolean };

/** A dot an edge can be drawn from, or an end of the edge selected. */
type DotShown = {
  /** The card, the group or the edge it is of. */
  readonly of: string;
  readonly which: Side | "from" | "to";
  /** Its middle, in the window. */
  readonly at: Point;
};

/** The toolbar above what is selected. */
type ToolbarShown = {
  /** What its buttons say, from the start, but those of `colors` and `arrows`. */
  readonly buttons: readonly string[];
  /** The colours to choose from, and the arrows; [] while it has none. */
  readonly colors: readonly ChoiceShown[];
  readonly arrows: readonly ChoiceShown[];
  /** In the window. */
  readonly rect: Rect;
};

/** An edge (連線) in sight, the ids of what it is between, and which ends have an arrow drawn. */
type EdgeShown = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly label: string;
  readonly arrows: readonly ("from" | "to")[];
  readonly selected: boolean;
  /** As the canvas file writes it. */
  readonly color?: CanvasColor;
};

/**
 * A card in sight drawn as a block of colour. The shape drawn says where it
 * is and its colour, and so which card it is; what a block does not show,
 * its kind and name, is that card's.
 */
type BlockShown = {
  readonly id: string;
  readonly kind: Card["kind"] | undefined;
  readonly name: string;
  /** Whether its frame is drawn over it as selected. */
  readonly selected: boolean;
  readonly rect: Rect;
  /** As the canvas file writes it, the card's own or its group's. */
  readonly color: CanvasColor | undefined;
};

/** 找卡片, or 加入筆記…, as its panel shows it. */
type FindShown = {
  readonly open: boolean;
  /** What is in its box, a composition in progress included. */
  readonly query: string;
  /** What is listed, from the top: the ids of cards and groups, or the paths of notes. */
  readonly found: readonly {
    readonly id: string;
    readonly name: string;
    /** Where it says it is, to tell it from others of its name; of a note, whether it is on the canvas already. */
    readonly where: string;
  }[];
  /** The id of the one Enter goes to, as a screen reader is told; undefined with none listed. */
  readonly current?: string;
  /** What it says under the list: that nothing has the name, or how many more do. */
  readonly says: string;
};

export type CanvasSnapshot = {
  /** The canvas point at the pane's top left corner, and the zoom, as drawn. */
  readonly view: { readonly x: number; readonly y: number; readonly zoom: number };
  /** Where the canvas is in the window. */
  readonly pane: Rect;
  /** What cards show at this zoom: their content, only their names, or only blocks of colour. */
  readonly detail: DetailLevel;
  /** Whether nothing is moving by itself: no animation, no redraw to come. What is being read is not waited for. */
  readonly settled: boolean;
  /** What the pointer or the fingers are doing. */
  readonly gesture: Gesture["kind"];
  /** The drag in progress that moves, resizes or selects; undefined with none. */
  readonly drag: DragShown | undefined;
  /** The ids of all that is selected, in sight or not, as the model has it. */
  readonly selected: readonly string[];
  /** The toolbar above what is selected; undefined while it is away. */
  readonly toolbar: ToolbarShown | undefined;
  /** What the open context menu lists, but the choices in it; undefined with none open. */
  readonly menu: readonly string[] | undefined;
  /** The colours and the arrows it lists, one of each chosen at most. */
  readonly menuChoices: readonly ChoiceShown[];
  /** The dots and the ends shown that an edge is dragged from. */
  readonly dots: readonly DotShown[];
  /** Whether it can be edited: `less`, only made smaller, as it is over the size limit; `none`, only looked at. */
  readonly allowed: Allowed;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** The text card being written in, and its editor as it is on screen. */
  readonly writing:
    | {
        readonly card: string;
        /** Added to be written in, and not kept if nothing is. */
        readonly isNew: boolean;
        readonly editor: EditorSnapshot;
      }
    | undefined;
  /** The edge whose text, or the group whose name, is being written, and what is in its box, a composition in progress included. */
  readonly labelling:
    | { readonly id: string; readonly text: string; readonly rect: Rect }
    | undefined;
  /** Whether it has changes not yet written to its file, or being written. */
  readonly unsaved: boolean;
  /** Those in sight, from the bottom to the top. */
  readonly cards: readonly CardShown[];
  /** The cards drawn as blocks of colour, read back from the shapes drawn. */
  readonly blocks: readonly BlockShown[];
  /** The name of a block, shown beside the mouse or for the one with the focus. */
  readonly nameTip: string | undefined;
  readonly groups: readonly GroupShown[];
  readonly edges: readonly EdgeShown[];
  /** The names of groups shown, on the group or over its blocks. */
  readonly groupNames: readonly string[];
  /** The zoom the bar at the bottom left says. */
  readonly zoomShown: string;
  /** Finding a card (找卡片). */
  readonly find: FindShown;
  /** Choosing a note to add (加入筆記…), and where on the canvas the frame says its card goes. */
  readonly addNote: FindShown & { readonly place?: Rect };
  /** The edge let go on empty canvas, while it is asked what it goes to (the menu, then `addNote`): its line, and the frame of the card to come, on the canvas. */
  readonly extending:
    | { readonly adds: Extending["adds"]; readonly line?: string; readonly place?: Rect }
    | undefined;
};

/** What `inPane` looks at. */
let looksIn: Element | undefined;

const canvasNow = (): PaneOnScreen | undefined =>
  looksIn === undefined
    ? paneOnScreen()
    : panesOnScreen().find(({ element }) => looksIn?.contains(element) === true);

const pane = (): PaneOnScreen => canvasNow() ?? panic("no canvas is on screen");

/** What `look` asks here is of the canvas in `within`, a pane (窗格) say, and not of the one in use. */
export const inPane = <T>(within: Element, look: () => T): T => {
  const before = looksIn;
  looksIn = within;
  try {
    return look();
  } finally {
    looksIn = before;
  }
};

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
  "named",
  "unread",
  "loading",
  "shown",
  "offline",
  "missing",
  "failed",
];
const KINDS: readonly Card["kind"][] = ["text", "file", "link"];
const GESTURES: readonly Gesture["kind"][] = [
  "idle",
  "pressed",
  "panning",
  "scrolling",
  "pinching",
  "zooming",
  "moving",
  "resizing",
  "selecting",
  "adding",
  "connecting",
  "reconnecting",
];

const DETAILS: readonly DetailLevel[] = ["content", "names", "blocks"];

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
  selected: element.dataset["selected"] === "true",
});

/** The area drawn as being selected, on the canvas. */
const areaDrawn = (shown: PaneOnScreen): Rect | undefined => {
  const area = shown.element.parentElement?.querySelector<HTMLElement>(".canvas-marquee");
  if (area === null || area === undefined) return undefined;
  const { x, y, zoom } = viewDrawn(shown);
  const { left, top, width, height } = area.style;
  const at = (side: string) => Number.parseFloat(side) / zoom;
  return { x: x + at(left), y: y + at(top), width: at(width), height: at(height) };
};

/** The card on its way from the sidebar (carried-card.tsx), as drawn in the window. */
const carriedDrawn = ({ element }: PaneOnScreen): Rect | undefined => {
  const card = element.parentElement?.querySelector(".canvas-carried > .canvas-card") ?? undefined;
  return card && rectOf(card);
};

const drawnOver = ({ element }: PaneOnScreen, selector: string): HTMLElement | undefined =>
  element.parentElement?.querySelector<HTMLElement>(selector) ?? undefined;

/** The edge on its way, as drawn. */
const lineDrawn = (shown: PaneOnScreen): DragShown["line"] => {
  const path = shown.element.querySelector("[data-drawing] > .canvas-edge-line")?.getAttribute("d");
  if (path === undefined || path === null) return undefined;
  const target = drawnOver(shown, ".canvas-target")?.dataset;
  return {
    path,
    joins: target && { node: target["target"] ?? "", side: said(SIDES, target["joins"]) },
  };
};

const dragShown = (shown: PaneOnScreen): DragShown | undefined => {
  const { gesture, preview } = shown.store.state();
  if (!isDragging(gesture) || preview === undefined) return undefined;
  const area = areaDrawn(shown);
  const carried = carriedDrawn(shown);
  const line = lineDrawn(shown);
  return {
    kind: gesture.kind,
    ids: preview.ids,
    rects: preview.rects,
    ...(area === undefined ? {} : { area }),
    ...(preview.adds === undefined || carried === undefined
      ? {}
      : { adds: { file: preview.adds.file, rect: carried } }),
    ...(preview.target === undefined ? {} : { target: preview.target }),
    ...(line === undefined ? {} : { line }),
    accepted: preview.accepted,
  };
};

const choicesIn = (root: Element, selector: string, attribute: string): readonly ChoiceShown[] =>
  found(root, selector).map((each) => ({
    name: each.ariaLabel ?? each.textContent.trim(),
    chosen: each.getAttribute(attribute) === "true",
  }));

const dotsDrawn = ({ element }: PaneOnScreen): readonly DotShown[] =>
  found(element.parentElement ?? element, "[data-dot]").map((dot) => {
    const { x, y, width, height } = rectOf(dot);
    return {
      of: dot.dataset["dotOf"] ?? "",
      which: said([...SIDES, "from", "to"] as const, dot.dataset["dot"]),
      at: { x: x + width / 2, y: y + height / 2 },
    };
  });

const labellingShown = ({ element }: PaneOnScreen): CanvasSnapshot["labelling"] => {
  const box = element.querySelector<HTMLInputElement | HTMLTextAreaElement>("[data-labels]");
  return box === null
    ? undefined
    : { id: box.dataset["labels"] ?? "", text: box.value, rect: rectOf(box) };
};

/** `text` as the box of the label holds it: a line break is written another way, or left out. */
const asInBox = ({ element }: PaneOnScreen, text: string): string => {
  const box = document.createElement(
    element.querySelector("textarea[data-labels]") === null ? "input" : "textarea",
  );
  box.value = text;
  return box.value;
};

const toolbarShown = ({ element }: PaneOnScreen): ToolbarShown | undefined => {
  const bar = element.parentElement?.querySelector(".canvas-toolbar") ?? undefined;
  if (bar === undefined || getComputedStyle(bar).visibility !== "visible") return undefined;
  return {
    buttons: found(bar, "button:not([aria-pressed])").map(
      ({ ariaLabel, textContent }) => ariaLabel ?? textContent.trim(),
    ),
    colors: choicesIn(bar, "[data-chooses=color] > button", "aria-pressed"),
    arrows: choicesIn(bar, "[data-chooses=arrows] > button", "aria-pressed"),
    rect: rectOf(bar),
  };
};

const menuShown = ({ element }: PaneOnScreen): readonly string[] | undefined => {
  const menu =
    element.parentElement?.querySelector(".entry-menu:popover-open:not([data-leaving])") ??
    undefined;
  return (
    menu && found(menu, "[role=menuitem]").map((item) => item.firstChild?.textContent?.trim() ?? "")
  );
};

const menuChoicesShown = ({ element }: PaneOnScreen): readonly ChoiceShown[] => {
  const menu =
    element.parentElement?.querySelector(".entry-menu:popover-open:not([data-leaving])") ??
    undefined;
  return menu === undefined ? [] : choicesIn(menu, "[role=menuitemradio]", "aria-checked");
};

const labelOf = (root: Element, edge: string | undefined): HTMLElement | undefined =>
  found(root, "[data-label-of]").find((label) => label.dataset["labelOf"] === edge);

const edgeShown = (root: Element, element: HTMLElement): EdgeShown => {
  const { edge = "", from = "", to = "" } = element.dataset;
  const color = element.style.getPropertyValue("--canvas-color");
  return {
    id: edge,
    from,
    to,
    label: labelOf(root, edge)?.textContent ?? "",
    arrows: found(element, "[data-end]").map((arrow) =>
      said(["from", "to"] as const, arrow.dataset["end"]),
    ),
    selected: element.dataset["selected"] === "true",
    ...(color === "" ? {} : { color: /^var\(--canvas-(.+)\)$/.exec(color)?.[1] ?? color }),
  };
};

const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/g;

/** The rectangles with round corners drawn in `path`, on the canvas (`blockShape` in canvas-card.tsx). */
const shapesIn = (path: Element): readonly Rect[] =>
  (path.getAttribute("d") ?? "")
    .split("z")
    .filter((shape) => shape !== "")
    .map((shape) => {
      // M x+r,y h w-2r a r,r 0 0 1 r,r v h-2r …
      const [x = NaN, y = NaN, w = NaN, r = NaN, , , , , , , h = NaN] = (
        shape.match(NUMBER) ?? []
      ).map(Number);
      return { x: x - r, y, width: w + 2 * r, height: h + 2 * r };
    });

const blockKey = ({ x, y, width, height }: Rect, color: string): string =>
  [...[x, y, width, height].map((each) => Math.round(each * 10)), color].join(" ");

/** The blocks drawn, where they are on the canvas; "" for one no card is to be drawn as. */
const blocksDrawn = ({ element, store }: PaneOnScreen): readonly Block[] => {
  const paths = found(element, ".canvas-blocks > path");
  if (paths.length === 0) return [];
  const cards = Map.groupBy(blocksOf(store.state().shown), ({ rect, color }) =>
    blockKey(rect, color ?? ""),
  );
  return paths.flatMap((path) => {
    const color = path.dataset["color"] ?? "";
    return shapesIn(path).map((rect) => ({
      id: cards.get(blockKey(rect, color))?.shift()?.id ?? "",
      rect,
      color: color === "" ? undefined : color,
    }));
  });
};

const blockShown = (
  { element, store, titleOf }: PaneOnScreen,
  { id, rect, color }: Block,
): BlockShown => {
  const card = cardById(store.state().shown, id);
  const frame = found(element, "[data-card]").find(({ dataset }) => dataset["card"] === id);
  return {
    id,
    kind: card?.kind,
    name:
      frame?.ariaLabel ??
      (card === undefined
        ? ""
        : cardLabel(card, card.kind === "file" ? titleOf(card.file) : undefined)),
    selected: frame?.dataset["selected"] === "true",
    rect,
    color,
  };
};

const writingShown = ({ element, store, editor }: PaneOnScreen): CanvasSnapshot["writing"] => {
  const card = found(element, '[data-written="true"]')[0]?.dataset["card"];
  const view = editor();
  if (card === undefined || view === undefined) return undefined;
  return {
    card,
    isNew: store.state().writing?.isNew === true,
    editor: snapshotOf(view),
  };
};

const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

const findShown = ({ element }: PaneOnScreen, kind: "find" | "add"): FindShown => {
  const panel =
    element.parentElement?.querySelector(`.canvas-find[data-panel="${kind}"]`) ?? undefined;
  const box = panel?.querySelector("input") ?? undefined;
  if (panel === undefined || box === undefined) {
    return { open: false, query: "", found: [], says: "" };
  }
  const textIn = (row: Element, part: string) => row.querySelector(part)?.textContent ?? "";
  const rows = found(panel, "[data-finds]");
  const active = box.getAttribute("aria-activedescendant");
  const current = rows.find(({ id }) => id === active)?.dataset["finds"];
  return {
    open: true,
    query: box.value,
    found: rows.map((row) => ({
      id: row.dataset["finds"] ?? "",
      name: textIn(row, ".canvas-find-name"),
      where: textIn(row, ".canvas-find-where"),
    })),
    ...(current === undefined ? {} : { current }),
    says: textIn(panel, ".canvas-find-says"),
  };
};

/** Where the frame of the card being chosen is drawn, on the canvas. */
const placeDrawn = ({ element }: PaneOnScreen): Rect | undefined => {
  const place = element.querySelector<HTMLElement>(".canvas-place");
  if (place === null) return undefined;
  const { left, top, width, height } = place.style;
  const [x = NaN, y = NaN, w = NaN, h = NaN] = [left, top, width, height].map(Number.parseFloat);
  return { x, y, width: w, height: h };
};

/** The canvas on screen as it is now. Panics when there is none. */
export const canvasSnapshot = (): CanvasSnapshot => {
  const shown = pane();
  const { element, store } = shown;
  const box = rectOf(element);
  const inSight = (each: Element) => touches(rectOf(each), box);
  const view = viewDrawn(shown);
  const state = store.state();
  const place = placeDrawn(shown);
  const line = lineDrawn(shown);
  const drawn = toScreen(view, { x: 0, y: 0 });
  const meant = toScreen(state.view, { x: 0, y: 0 });
  return {
    view,
    pane: box,
    detail: said(DETAILS, element.dataset["detail"]),
    settled:
      state.flight === undefined &&
      shown.drawing.empty() &&
      near(drawn.x, meant.x) &&
      near(drawn.y, meant.y),
    gesture: said(GESTURES, element.dataset["gesture"]),
    drag: dragShown(shown),
    selected: state.selected,
    toolbar: toolbarShown(shown),
    menu: menuShown(shown),
    menuChoices: menuChoicesShown(shown),
    dots: dotsDrawn(shown),
    allowed: state.allowed,
    writing: writingShown(shown),
    labelling: labellingShown(shown),
    canUndo: (state.editing?.undos.length ?? 0) > 0,
    canRedo: (state.editing?.redos.length ?? 0) > 0,
    unsaved: shown.unsaved(),
    cards: found(element, "[data-card]").filter(inSight).map(cardShown),
    blocks: blocksDrawn(shown)
      .map((block) => {
        const { x, y, width, height } = rectToScreen(view, block.rect);
        return { ...block, rect: { x: box.x + x, y: box.y + y, width, height } };
      })
      .filter(({ rect }) => touches(rect, box))
      .map((block) => blockShown(shown, block)),
    nameTip: element.parentElement?.querySelector(".canvas-name-tip")?.textContent ?? undefined,
    groups: found(element, "[data-group]").filter(inSight).map(groupShown),
    edges: found(element, "[data-edge]")
      .filter((edge) => {
        const label = labelOf(element, edge.dataset["edge"]);
        return inSight(edge) || (label !== undefined && inSight(label));
      })
      .map((edge) => edgeShown(element, edge)),
    groupNames: found(element, ".canvas-group-label, .canvas-group-name")
      .filter(inSight)
      .map(({ textContent }) => textContent),
    zoomShown: element.parentElement?.querySelector(".canvas-zoom-level")?.textContent ?? "",
    find: findShown(shown, "find"),
    addNote: {
      ...findShown(shown, "add"),
      // Of the menu, not of the panel.
      ...(place === undefined || state.extending?.settled === false ? {} : { place }),
    },
    extending: state.extending && {
      adds: state.extending.adds,
      ...(line === undefined ? {} : { line: line.path }),
      ...(place === undefined ? {} : { place }),
    },
  };
};

/** Resolves once no animation goes on and what it came to is drawn. Reading files is not waited for (`cardsLoaded`). */
export const settled = async (): Promise<void> => {
  const { store, drawing } = pane();
  do {
    await store.still();
    await drawing.drawn();
    // The frame after it is drawn from the state as it is now.
    if (document.visibilityState === "visible") {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  } while (store.state().flight !== undefined);
};

/** Whether the card in `element` shows what it is to show at this zoom, its images too, or why it cannot. */
const isLoaded = (element: HTMLElement): boolean => {
  const { content } = cardShown(element);
  return (
    content !== "unread" &&
    content !== "loading" &&
    // An image embedded in a note has nothing in its place until it is drawn, or it is said why not.
    element.querySelector(".kushi-figure:empty") === null
  );
};

/**
 * Resolves once the cards of these ids are drawn with what they are to show
 * at this zoom, or why they cannot. A card is read once the view rests on
 * it, which the app's clock tells: with a manual clock, the test advances
 * it after a move.
 */
export const cardsLoaded = (...ids: readonly string[]): Promise<void> => {
  const { element } = pane();
  const loaded = () =>
    ids.every((id) =>
      found(element, "[data-card]").some((card) => card.dataset["card"] === id && isLoaded(card)),
    );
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
  const { shown: canvas, view } = store.state();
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

const blockText = ({ id, rect, color }: Block): string =>
  `${id} at ${roughly(rect)}${color === undefined ? "" : ` in ${color}`}`;

const dotText = ({ of, which, at: { x, y } }: DotShown): string =>
  `${which} of ${of} at ${Math.round(x)} ${Math.round(y)}`;

const sameRect = (a: Rect, b: Rect): boolean =>
  near(a.x, b.x) && near(a.y, b.y) && near(a.width, b.width) && near(a.height, b.height);

/**
 * How the canvas on screen is not what its model says: what of it is drawn,
 * in which order, where, at which level of detail, how the edges run and what they say, and what is selected.
 * None when it all agrees, and when no canvas is on screen.
 */
export const checkCanvas = (): readonly CanvasMismatch[] => {
  const shown = canvasNow();
  if (shown === undefined || !shown.element.isConnected) return [];
  const { element, store } = shown;
  const state = store.state();
  const { shown: canvas, selected, gesture, detail, preview } = state;
  const mismatches: CanvasMismatch[] = [];
  const compare = (what: string, expected: unknown, actual: unknown) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
      mismatches.push({ what, expected, shown: actual });
    }
  };
  const elements = found(element, "[data-card], [data-group]");
  const focusedEdge = found(element, "[data-edge]").find((each) => each === document.activeElement);
  const idOf = ({ dataset }: HTMLElement) => dataset["card"] ?? dataset["group"] ?? "";
  const focused = elements.find((each) => each.contains(document.activeElement));
  compare("the level of detail", detail, element.dataset["detail"]);
  compare(
    "the cards and groups near what is in sight, from the bottom up",
    nodesDrawn(state, focused && idOf(focused)).map(({ id }) => id),
    elements.map(idOf),
  );
  compare(
    "the cards drawn as blocks",
    detail === "blocks" ? blocksOf(canvas).map(blockText).toSorted() : [],
    blocksDrawn(shown).map(blockText).toSorted(),
  );
  const labels = detail === "content";
  compare(
    "the edges near what is in sight, in order",
    edgesNear(
      drawnEdges(canvas),
      state,
      (focused && idOf(focused)) ?? focusedEdge?.dataset["edge"],
    ).map(({ edge: { id, from, to, label, color }, path }) => ({
      id,
      from: from.node,
      to: to.node,
      label: labels ? label : "",
      arrows: [...(from.arrow ? ["from"] : []), ...(to.arrow ? ["to"] : [])],
      selected: selected.includes(id) && edgeById(canvas, id) !== undefined,
      ...(color === undefined ? {} : { color }),
      line: curve(path),
    })),
    found(element, "[data-edge]").map((edge) => ({
      ...edgeShown(element, edge),
      line: edge.querySelector(".canvas-edge-line")?.getAttribute("d"),
    })),
  );
  const { found: listed, current } = findShown(shown, "find");
  const findable = new Map(
    (listed.length === 0 ? [] : findablesIn(canvas, shown.titleOf)).map((each) => [each.id, each]),
  );
  compare(
    "what the find panel lists",
    listed.map(({ id }) => {
      const item = findable.get(id);
      return `${id}: ${(item?.name ?? "") + (item?.section ?? "")}, ${item === undefined ? "" : whereOf(item)}`;
    }),
    listed.map(({ id, name, where }) => `${id}: ${name}, ${where}`),
  );
  compare(
    "what the find panel says is chosen",
    current === undefined ? [] : [current],
    found(
      element.parentElement ?? element,
      ".canvas-find[data-panel=find] [aria-selected=true]",
    ).map(({ dataset }) => dataset["finds"]),
  );
  const { writing, labelling } = state;
  const labelBox = labellingShown(shown);
  compare("the label being written", labelling?.id, labelBox?.id);
  // What is being composed is told to the model when it ends.
  if (labelling !== undefined && !shown.composing()) {
    compare("the text of the label being written", asInBox(shown, labelling.text), labelBox?.text);
  }
  compare(
    "the cards being written in",
    writing === undefined ? [] : [writing.card.id],
    found(element, '[data-written="true"]').map(idOf),
  );
  const view = shown.editor();
  compare("whether there is an editor", writing !== undefined, view !== undefined);
  if (writing !== undefined && view !== undefined) {
    if (!view.composing()) compare("the text being written", writing.text, view.text());
    const inEditor = checkConsistency(view);
    if (inEditor.length > 0) {
      compare("the editor in the card", "its model", formatMismatches(inEditor));
    }
  }
  compare("the gesture", gesture.kind, element.dataset["gesture"]);
  const drawnLine = lineDrawn(shown);
  const line = preview?.line?.path ?? extendedLine(state);
  compare(
    "the edge on its way, and what it would join",
    line && {
      path: curve(line),
      joins:
        preview?.target === undefined
          ? undefined
          : { node: preview.target, side: preview.line?.side },
    },
    drawnLine,
  );
  if (state.extending !== undefined) {
    compare("the frame of the card it would go to", placeOf(state.extending), placeDrawn(shown));
  }
  const dots: readonly DotShown[] = [
    ...dotsShown(state).map(({ node, side, at }) => ({ of: node, which: side, at })),
    ...handlesShown(state).map(({ edge, end, at }) => ({ of: edge, which: end, at })),
  ];
  compare(
    "the dots edges are drawn from",
    dots.map(dotText),
    dotsDrawn(shown).map(({ of, which, at }, index) => {
      const { x, y } = rectOf(element);
      const drawn = { of, which, at: { x: at.x - x, y: at.y - y } };
      // Half way between two pixels, the least difference would round them apart.
      const expected = dots[index]?.at;
      const isThere = expected && near(expected.x, drawn.at.x) && near(expected.y, drawn.at.y);
      return dotText(isThere === true ? { ...drawn, at: expected } : drawn);
    }),
  );
  const area = areaDrawn(shown);
  compare("the area being selected", preview?.area && roughly(preview.area), area && roughly(area));
  const carried = carriedDrawn(shown);
  const box = rectOf(element);
  const adds = preview?.adds && rectToScreen(state.view, preview.adds.rect);
  compare(
    "the card on its way from the sidebar",
    adds && roughly({ ...adds, x: adds.x + box.x, y: adds.y + box.y }),
    carried && roughly(carried),
  );
  const dragged = new Set(preview?.ids);
  for (const each of elements) {
    const node = nodeById(canvas, idOf(each));
    if (node === undefined) continue;
    const expected = rectInClient(node.id);
    const actual = rectOf(each);
    if (!sameRect(expected, actual)) {
      compare(`where ${node.id} is`, roughly(expected), `${roughly(actual)} (in pixels)`);
    }
    const says = each.dataset["selected"] === "true";
    compare(`whether ${node.id} is selected`, selected.includes(node.id), says);
    compare(
      `whether ${node.id} is dragged`,
      dragged.has(node.id),
      each.dataset["dragged"] === "true",
    );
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
