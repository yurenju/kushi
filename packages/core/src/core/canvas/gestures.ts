/**
 * What the pointer, the fingers, the wheel and the keys do on a canvas
 * (白板): one state machine, `(state, input event) → state`, that knows
 * nothing of the DOM (ADR 0022). The app only tells it what the browser
 * said and draws the state it comes to. Every other gesture (dragging a
 * card, selecting an area, drawing an edge) is to be one more `Gesture`.
 *
 * Points are screen points, counted from the canvas pane's top left corner.
 */
import { unreachable } from "../../lib/result/index.ts";
import { type Canvas, type CanvasNode, isCard } from "./canvas-file.ts";
import { detailAt, type DetailLevel } from "./detail.ts";
import { boundsOf, distance, type Point, type Size } from "./geometry.ts";
import { cardAt, nodeById } from "./on-canvas.ts";
import {
  centeredOn,
  fittingZoom,
  fitView,
  limitedZoom,
  panBy,
  revealing,
  showsAll,
  toCanvas,
  type View,
  viewBetween,
  viewHolding,
  zoomAt,
} from "./viewport.ts";

/** The modifiers held; `command` is the command key (命令鍵), and what a trackpad's pinch comes with. */
export type HeldKeys = {
  readonly command: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
};

export type CanvasKey =
  | "escape"
  | "up"
  | "down"
  | "left"
  | "right"
  /** A page up or down in the content of the selected card, to its start and its end. */
  | "pageUp"
  | "pageDown"
  | "start"
  | "end"
  /** Opens the card with the focus. */
  | "open"
  /** Selects the card with the focus. */
  | "select"
  | "zoomIn"
  | "zoomOut"
  /** Shows all of it (看全部). */
  | "fit";

type Told = { readonly time: number; readonly held: HeldKeys };
type PointerTold = Told & { readonly pointer: number; readonly at: Point };

export type CanvasEvent =
  | (PointerTold & {
      readonly type: "down";
      readonly touch: boolean;
      /** The card under it whose content is taller than it, if one is, and how far that is scrolled, in canvas pixels. */
      readonly scrollable: Scrollable | undefined;
    })
  /** `pressed`: whether the pointer is still down, which a mouse is not when its release went elsewhere. */
  | (PointerTold & { readonly type: "move"; readonly pressed: boolean })
  | (PointerTold & { readonly type: "up" })
  /**
   * A trackpad's pinch, where the browser tells of it as a gesture of its
   * own (desktop Safari) and not as a wheel: `scale` is how far apart the
   * fingers are, by how far they were at its start.
   */
  | { readonly type: "zoomStart"; readonly at: Point }
  | { readonly type: "zoomTo"; readonly at: Point; readonly scale: number }
  | { readonly type: "zoomEnd" }
  /** A mouse, not a finger, is over this point; `undefined`, over the canvas no more. */
  | { readonly type: "hover"; readonly at: Point | undefined }
  /**
   * The one way a gesture ends without being done: the browser took the
   * pointer (`pointercancel`), its capture was lost, or, with no `pointer`,
   * the window lost the focus. A `move` of what is no longer `pressed` is one too.
   */
  | { readonly type: "cancel"; readonly pointer?: number }
  | (Told & {
      readonly type: "wheel";
      readonly at: Point;
      readonly dx: number;
      readonly dy: number;
      readonly unit: "pixel" | "line" | "page";
      /** The card under the pointer whose content is taller than it and scrolls, if one is. */
      readonly scrollable: string | undefined;
    })
  /** A key pressed on the canvas, or its button; `card` has the focus. */
  | (Told & { readonly type: "key"; readonly key: CanvasKey; readonly card: string | undefined })
  /** The keyboard brought the focus to a card or a group. */
  | { readonly type: "focus"; readonly node: string }
  /** A card or a group was chosen from those found (找卡片): it is gone to, and a card selected. */
  | { readonly type: "goTo"; readonly node: string; readonly time: number }
  /** Time goes on while the view is on its way (`flight`). */
  | { readonly type: "tick"; readonly time: number }
  | { readonly type: "resize"; readonly size: Size }
  /** The file was read again. */
  | { readonly type: "canvas"; readonly canvas: Canvas };

type Scrollable = { readonly card: string; readonly top: number };

type Finger = {
  readonly pointer: number;
  readonly at: Point;
  /** The canvas point under it. */ readonly held: Point;
};

export type Gesture =
  | { readonly kind: "idle" }
  /** Down, and not yet far enough to be a drag: let go here, it is a click. */
  | (Finger & {
      readonly kind: "pressed";
      readonly card: string | undefined;
      /** The content a drag from here scrolls; it moves the canvas when there is none. */
      readonly scrolls: Scrollable | undefined;
    })
  | (Finger & { readonly kind: "panning" })
  /** A finger drags the content of a selected card, from where it was when put down at `from`. */
  | (Finger & { readonly kind: "scrolling"; readonly from: Point; readonly scrolls: Scrollable })
  | { readonly kind: "pinching"; readonly fingers: readonly [Finger, Finger] }
  /** A trackpad's pinch about the canvas point `held`, from the zoom `from`. */
  | {
      readonly kind: "zooming";
      readonly at: Point;
      readonly held: Point;
      readonly from: number;
    };

/** What an event asks of the app, beyond drawing the state. */
export type Asks =
  /** To open what the card shows. */
  | { readonly open: string }
  /** To let the browser scroll this card's content. */
  | { readonly scroll: string }
  /** To scroll this card's content to `top`, in canvas pixels from its start, as near as it goes. */
  | { readonly scrollTo: string; readonly top: number }
  /** To scroll this card's content by as many pages; to its start or end by infinitely many. */
  | { readonly scrollBy: string; readonly pages: number };

export type CanvasState = {
  readonly canvas: Canvas;
  readonly size: Size;
  readonly view: View;
  /** How much the cards show at this zoom. */
  readonly detail: DetailLevel;
  /** The card whose block a mouse rests on, and where, to say its name there. */
  readonly hovered: { readonly card: string; readonly at: Point } | undefined;
  /** The ids of the selected cards. */
  readonly selected: readonly string[];
  readonly gesture: Gesture;
  /** The way the view is on, by a button or a key: each tick takes it further. */
  readonly flight: { readonly from: View; readonly to: View; readonly started: number } | undefined;
  /** The last click, which another one soon after makes a double click. */
  readonly click: { readonly card: string; readonly time: number } | undefined;
  /** Of the last event only. */
  readonly asks: Asks | undefined;
};

/** How far a pointer goes, in pixels, before a press is a drag. */
export const DRAG_DISTANCE = 4;

/** How soon after a click another makes a double click, in milliseconds. */
const DOUBLE_CLICK_MS = 500;

/** How long the view takes to where a button or a key sends it. */
const FLIGHT_MS = 350;

/** How large a card gone to is shown, when the zoom there was shows no content or may not. */
const READING_ZOOM = 0.6;

/** How far an arrow key moves the canvas, in pixels. */
const ARROW_STEP = 80;

/** How much a button or a key zooms. */
const ZOOM_STEP = 1.25;

/** How much a wheel's pixel zooms, and the most of them one event counts for: a mouse's notch is 100 or more. */
const WHEEL_ZOOM = 0.006;
const WHEEL_ZOOM_MOST = 80;

/** What a line of a wheel that counts lines is worth. */
const LINE_PIXELS = 30;

/** The room left around a card or a group brought onto the screen. */
const REVEAL_MARGIN = 24;

const IDLE: Gesture = { kind: "idle" };

const fitOf = (canvas: Canvas, size: Size): View =>
  fitView(boundsOf(canvas.nodes.map(({ rect }) => rect)), size);

/** `canvas` opened in a pane of `size`, at `place`, or showing all of it. */
export const openCanvas = (canvas: Canvas, size: Size, place?: View): CanvasState => {
  const view = place ?? fitOf(canvas, size);
  return {
    canvas,
    size,
    view,
    detail: detailAt(view.zoom),
    hovered: undefined,
    selected: [],
    gesture: IDLE,
    flight: undefined,
    click: undefined,
    asks: undefined,
  };
};

/** `finger` where it now is, over the canvas point then under it. */
const regrabbed = (view: View, { pointer, at }: Finger): Finger => ({
  pointer,
  at,
  held: toCanvas(view, at),
});

/** The view moved to `view` at once, not by the pointer: what the pointer holds is then what is under it. */
const withView = (state: CanvasState, view: View): CanvasState => {
  const { gesture } = state;
  const moved = { ...state, view, flight: undefined };
  switch (gesture.kind) {
    case "idle":
      return moved;
    case "pressed":
    case "panning":
    case "scrolling":
      return { ...moved, gesture: { ...gesture, ...regrabbed(view, gesture) } };
    case "zooming":
      return { ...moved, gesture: { ...gesture, held: toCanvas(view, gesture.at) } };
    case "pinching": {
      const [a, b] = gesture.fingers;
      return {
        ...moved,
        gesture: { ...gesture, fingers: [regrabbed(view, a), regrabbed(view, b)] },
      };
    }
    default:
      return unreachable(gesture);
  }
};

/** The view under two fingers: what each holds is under it, as near as the zoom limits let it. */
const pinchedView = (view: View, [a, b]: readonly [Finger, Finger]): View => {
  const apart = distance(a.held, b.held);
  if (apart === 0) return view;
  const zoom = limitedZoom(distance(a.at, b.at) / apart, view.zoom);
  const between = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  return viewHolding(between(a.held, b.held), between(a.at, b.at), zoom);
};

/** `card` when its content is what scrolls: it is selected, and shows its content. */
const scrolledIn = (state: CanvasState, card: string | undefined): string | undefined =>
  card !== undefined && state.detail === "content" && state.selected.includes(card)
    ? card
    : undefined;

const down = (state: CanvasState, event: Extract<CanvasEvent, { type: "down" }>): CanvasState => {
  const { gesture } = state;
  const finger = {
    pointer: event.pointer,
    at: event.at,
    held: toCanvas(state.view, event.at),
  };
  // On a touch screen Safari tells of a pinch both ways: the fingers are what counts.
  if (gesture.kind === "idle" || gesture.kind === "zooming") {
    const card = cardAt(state.canvas, finger.held)?.id;
    const scrolls = event.touch ? scrolledIn(state, event.scrollable?.card) : undefined;
    return {
      ...state,
      flight: undefined,
      gesture: {
        ...finger,
        kind: "pressed",
        card,
        scrolls: scrolls === undefined ? undefined : event.scrollable,
      },
    };
  }
  // A second finger makes a pinch of whatever the first was doing; more of them do nothing.
  if (!event.touch || gesture.kind === "pinching" || gesture.pointer === event.pointer) {
    return state;
  }
  const first = regrabbed(state.view, gesture);
  return { ...state, gesture: { kind: "pinching", fingers: [first, finger] } };
};

/** The gesture and the view once its pointer is at the event's point. */
const moved = (
  state: CanvasState,
  { pointer, at }: { readonly pointer: number; readonly at: Point },
): CanvasState => {
  const { gesture } = state;
  switch (gesture.kind) {
    case "idle":
    case "zooming":
      return state;
    case "pressed":
      if (gesture.pointer !== pointer || distance(gesture.at, at) <= DRAG_DISTANCE) return state;
      return moved(
        {
          ...state,
          gesture:
            gesture.scrolls === undefined
              ? { kind: "panning", pointer, at, held: gesture.held }
              : {
                  kind: "scrolling",
                  pointer,
                  at,
                  held: gesture.held,
                  from: gesture.at,
                  scrolls: gesture.scrolls,
                },
        },
        { pointer, at },
      );
    case "scrolling": {
      if (gesture.pointer !== pointer) return state;
      const { card, top } = gesture.scrolls;
      return {
        ...state,
        gesture: { ...gesture, at },
        asks: { scrollTo: card, top: top + (gesture.from.y - at.y) / state.view.zoom },
      };
    }
    case "panning": {
      if (gesture.pointer !== pointer) return state;
      return {
        ...state,
        view: viewHolding(gesture.held, at, state.view.zoom),
        gesture: { kind: "panning", pointer, at, held: gesture.held },
      };
    }
    case "pinching": {
      const [a, b] = gesture.fingers;
      if (a.pointer !== pointer && b.pointer !== pointer) return state;
      const fingers = [
        a.pointer === pointer ? { ...a, at } : a,
        b.pointer === pointer ? { ...b, at } : b,
      ] as const;
      return {
        ...state,
        view: pinchedView(state.view, fingers),
        gesture: { kind: "pinching", fingers },
      };
    }
    default:
      return unreachable(gesture);
  }
};

const clicked = (state: CanvasState, card: string | undefined, time: number): CanvasState => {
  if (card === undefined) return { ...state, selected: [], click: undefined };
  const last = state.click;
  const twice = last?.card === card && time - last.time <= DOUBLE_CLICK_MS;
  return {
    ...state,
    selected: [card],
    click: twice ? undefined : { card, time },
    asks: twice ? { open: card } : undefined,
  };
};

const up = (state: CanvasState, event: Extract<CanvasEvent, { type: "up" }>): CanvasState => {
  // Where it is let go counts as well: the browser may tell of no move before it.
  const last = moved(state, event);
  const { gesture } = last;
  switch (gesture.kind) {
    case "idle":
    case "zooming":
      return last;
    case "pressed":
      if (gesture.pointer !== event.pointer) return last;
      return clicked({ ...last, gesture: IDLE }, gesture.card, event.time);
    case "panning":
    case "scrolling":
      return gesture.pointer === event.pointer
        ? { ...last, gesture: IDLE, click: undefined }
        : last;
    case "pinching": {
      const left = gesture.fingers.find(({ pointer }) => pointer !== event.pointer);
      if (left === undefined || gesture.fingers.every(({ pointer }) => pointer !== event.pointer)) {
        return last;
      }
      return { ...last, gesture: { kind: "panning", ...regrabbed(last.view, left) } };
    }
    default:
      return unreachable(gesture);
  }
};

/** The gesture is over without being done. The view stays where it got to: it is no change to the canvas. */
const cancelled = (state: CanvasState): CanvasState => ({
  ...state,
  gesture: IDLE,
  click: undefined,
});

const isPartOf = (gesture: Gesture, pointer: number): boolean => {
  switch (gesture.kind) {
    case "idle":
    case "zooming":
      return false;
    case "pressed":
    case "panning":
    case "scrolling":
      return gesture.pointer === pointer;
    case "pinching":
      return gesture.fingers.some((finger) => finger.pointer === pointer);
    default:
      return unreachable(gesture);
  }
};

const zoomedTo = (
  state: CanvasState,
  { at, scale }: Extract<CanvasEvent, { type: "zoomTo" }>,
): CanvasState => {
  const { gesture, view } = state;
  if (gesture.kind !== "zooming") return state;
  return {
    ...state,
    view: viewHolding(gesture.held, at, limitedZoom(gesture.from * scale, view.zoom)),
    gesture: { ...gesture, at },
  };
};

const wheel = (state: CanvasState, event: Extract<CanvasEvent, { type: "wheel" }>): CanvasState => {
  if (state.gesture.kind === "pinching" || state.gesture.kind === "zooming") return state;
  const { width, height } = state.size;
  const worth = (amount: number, page: number): number =>
    event.unit === "pixel" ? amount : amount * (event.unit === "line" ? LINE_PIXELS : page);
  const sideways = event.held.shift && event.dx === 0;
  const dx = worth(sideways ? event.dy : event.dx, width);
  const dy = worth(sideways ? 0 : event.dy, height);
  if (event.held.command) {
    const by = Math.min(WHEEL_ZOOM_MOST, Math.max(-WHEEL_ZOOM_MOST, dy));
    return withView(state, zoomAt(state.view, event.at, Math.exp(-by * WHEEL_ZOOM)));
  }
  const scrolls = scrolledIn(state, event.scrollable);
  if (scrolls !== undefined) return { ...state, asks: { scroll: scrolls } };
  return withView(state, panBy(state.view, dx, dy));
};

/** On its way to `to`; pressed again on the way, a zoom goes on from where the last one was going. */
const onWay = (state: CanvasState, to: (from: View) => View, time: number): CanvasState => ({
  ...cancelled(state),
  flight: { from: state.view, to: to(state.flight?.to ?? state.view), started: time },
});

/** Where to look at `node` from: all of a group; a card at the zoom there is if that shows content, as far out as it takes to see it whole. */
const viewOf = (node: CanvasNode, size: Size, { zoom }: View): View => {
  if (!isCard(node)) return fitView(node.rect, size);
  const reading = detailAt(zoom, "names") === "content" ? zoom : READING_ZOOM;
  return centeredOn(node.rect, size, Math.min(reading, fittingZoom(node.rect, size)));
};

const wentTo = (state: CanvasState, id: string, time: number): CanvasState => {
  const node = nodeById(state.canvas, id);
  if (node === undefined) return state;
  const flying = onWay(state, (from) => viewOf(node, state.size, from), time);
  return { ...flying, selected: isCard(node) ? [id] : [] };
};

/** The content of the selected card scrolled by `pages`: of the one with the focus, `card`, when it is one. */
const paged = (state: CanvasState, card: string | undefined, pages: number): CanvasState => {
  const scrolls = scrolledIn(state, card) ?? scrolledIn(state, state.selected[0]);
  return scrolls === undefined ? state : { ...state, asks: { scrollBy: scrolls, pages } };
};

const pressedKey = (
  state: CanvasState,
  { key, card, time }: Extract<CanvasEvent, { type: "key" }>,
): CanvasState => {
  const middle = { x: state.size.width / 2, y: state.size.height / 2 };
  switch (key) {
    case "escape":
      return state.gesture.kind === "idle" ? { ...state, selected: [] } : cancelled(state);
    case "up":
      return withView(state, panBy(state.view, 0, -ARROW_STEP));
    case "down":
      return withView(state, panBy(state.view, 0, ARROW_STEP));
    case "left":
      return withView(state, panBy(state.view, -ARROW_STEP, 0));
    case "right":
      return withView(state, panBy(state.view, ARROW_STEP, 0));
    case "pageUp":
      return paged(state, card, -1);
    case "pageDown":
      return paged(state, card, 1);
    case "start":
      return paged(state, card, -Infinity);
    case "end":
      return paged(state, card, Infinity);
    case "open":
      return card === undefined ? state : { ...state, asks: { open: card } };
    case "select":
      return card === undefined ? state : { ...state, selected: [card] };
    case "zoomIn":
      return onWay(state, (view) => zoomAt(view, middle, ZOOM_STEP), time);
    case "zoomOut":
      return onWay(state, (view) => zoomAt(view, middle, 1 / ZOOM_STEP), time);
    case "fit":
      return onWay(state, () => fitOf(state.canvas, state.size), time);
    default:
      return unreachable(key);
  }
};

const ticked = (state: CanvasState, time: number): CanvasState => {
  const { flight } = state;
  if (flight === undefined) return state;
  const progress = Math.min(1, Math.max(0, (time - flight.started) / FLIGHT_MS));
  // Fast first, slow at the end.
  const view = viewBetween(flight.from, flight.to, 1 - (1 - progress) ** 3);
  return { ...state, view, flight: progress === 1 ? undefined : flight };
};

const focused = (state: CanvasState, id: string): CanvasState => {
  const node = nodeById(state.canvas, id);
  if (node === undefined) return state;
  // It comes into sight by itself.
  if (state.flight !== undefined && showsAll(state.flight.to, state.size, node.rect)) return state;
  return withView(state, revealing(state.view, state.size, node.rect, REVEAL_MARGIN));
};

const readAgain = (state: CanvasState, canvas: Canvas): CanvasState => {
  const cards = new Set(canvas.nodes.filter(isCard).map(({ id }) => id));
  return { ...state, canvas, selected: state.selected.filter((id) => cards.has(id)) };
};

/** The card whose name is said for a mouse at `at`: one drawn as a block, while nothing moves. */
const hoveredAt = (state: CanvasState, at: Point | undefined): CanvasState["hovered"] => {
  if (at === undefined || state.detail !== "blocks") return undefined;
  if (state.gesture.kind !== "idle" || state.flight !== undefined) return undefined;
  const card = cardAt(state.canvas, toCanvas(state.view, at))?.id;
  return card === undefined ? undefined : { card, at };
};

/** The state `event` brings `state` to. */
export const stepCanvas = (before: CanvasState, event: CanvasEvent): CanvasState => {
  const next = handled(before, event);
  const detail = detailAt(next.view.zoom, before.detail);
  const still = next.view === before.view && next.canvas === before.canvas;
  const hovered =
    event.type === "hover"
      ? hoveredAt({ ...next, detail }, event.at)
      : still && next.gesture.kind === "idle"
        ? before.hovered
        : undefined;
  return detail === next.detail && hovered === next.hovered ? next : { ...next, detail, hovered };
};

const handled = (before: CanvasState, event: CanvasEvent): CanvasState => {
  const state = before.asks === undefined ? before : { ...before, asks: undefined };
  switch (event.type) {
    case "down":
      return down(state, event);
    case "move":
      return event.pressed || !isPartOf(state.gesture, event.pointer)
        ? moved(state, event)
        : cancelled(state);
    case "up":
      return up(state, event);
    case "zoomStart":
      return state.gesture.kind === "idle"
        ? {
            ...state,
            flight: undefined,
            gesture: {
              kind: "zooming",
              at: event.at,
              held: toCanvas(state.view, event.at),
              from: state.view.zoom,
            },
          }
        : state;
    case "zoomTo":
      return zoomedTo(state, event);
    case "zoomEnd":
      return state.gesture.kind === "zooming" ? cancelled(state) : state;
    case "hover":
      return state;
    case "cancel":
      return event.pointer === undefined || isPartOf(state.gesture, event.pointer)
        ? cancelled(state)
        : state;
    case "wheel":
      return wheel(state, event);
    case "key":
      return pressedKey(state, event);
    case "focus":
      return focused(state, event.node);
    case "goTo":
      return wentTo(state, event.node, event.time);
    case "tick":
      return ticked(state, event.time);
    case "resize":
      return { ...state, size: event.size };
    case "canvas":
      return readAgain(state, event.canvas);
    default:
      return unreachable(event);
  }
};
