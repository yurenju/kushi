/**
 * What the pointer, the fingers, the wheel and the keys do on a canvas
 * (白板): one state machine, `(state, input event) → state`, that knows
 * nothing of the DOM (ADR 0022). The app only tells it what the browser
 * said and draws the state it comes to. What a drag does to the canvas is in
 * `drags.ts`: each kind is one more `Gesture`, which all go the same way.
 *
 * Points are screen points, counted from the canvas pane's top left corner.
 */
import { unreachable } from "../../lib/result/index.ts";
import { addingStep } from "./adding.ts";
import { removing } from "./arranging.ts";
import type { CanvasEdit } from "./canvas-document.ts";
import { type Canvas, type CanvasNode, isCard } from "./canvas-file.ts";
import { detailAt } from "./detail.ts";
import {
  canvasWith,
  type Drag,
  type DragPress,
  type DragPreview,
  editsOf,
  type Grip,
  gripAt,
  type Inside,
  movedBy,
  previewOf,
  resized,
} from "./drags.ts";
import {
  changedElsewhere,
  filesGoneFrom,
  filesMovedIn,
  forgetting,
  type Repeated,
  SAME_STEP_MS,
  startEditing,
  stepped,
} from "./editing.ts";
import { joinedAt, sideMiddle } from "./edge-path.ts";
import { extendingFrom } from "./extending.ts";
import {
  boundsOf,
  centerOf,
  contains,
  distance,
  type Point,
  type Rect,
  rectAround,
} from "./geometry.ts";
import { labelOf } from "./labelling.ts";
import {
  cardAt,
  cardById,
  edgeById,
  edgesAt,
  innermostGroupAt,
  isOnCanvas,
  nodeById,
  withContents,
} from "./on-canvas.ts";
import {
  type Dot,
  dotsAround,
  edgeAt,
  type EdgeHandle,
  endsOf,
  groupAt,
  handleAt,
  isAroundDots,
} from "./pointing.ts";
import {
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
import { draftOn } from "./writing.ts";
import {
  type Asks,
  canAdd,
  cancelled,
  type CanvasEvent,
  carriedCard,
  type CanvasKey,
  type CanvasState,
  DRAG_DISTANCE,
  draggedBy,
  type Dragging,
  dragTo,
  type EditingKey,
  type Finger,
  fitOf,
  type Gesture,
  IDLE,
  isDragging,
  isWriting,
  isWrittenIn,
  onWay,
  type Pointed,
  regrabbed,
  type ResizingKey,
  REVEAL_MARGIN,
  revealed,
  stillSelected,
  viewOf,
  withCarried,
  withEditing,
  withEdits,
  withView,
} from "./canvas-state.ts";
import {
  addsText,
  finished,
  labelled,
  labellingAfter,
  labels,
  middleOfEdge,
  typed,
  writes,
  writingAfter,
  writingAfterMove,
} from "./writing-steps.ts";

/** How soon after a click another makes a double click, in milliseconds. */
const DOUBLE_CLICK_MS = 500;

/** How far apart two clicks on empty canvas may be to be a double click, in pixels. */
const DOUBLE_CLICK_DISTANCE = 8;

/** How long the view takes to where a button or a key sends it. */
const FLIGHT_MS = 350;

/** How far an arrow key moves the canvas, in pixels. */
const ARROW_STEP = 80;

/** How far an arrow key moves what is selected, in canvas pixels, and with Shift. */
const NUDGE = 20;
const NUDGE_FAR = 100;

/** How much a button or a key zooms. */
const ZOOM_STEP = 1.25;

/** How much a wheel's pixel zooms, and the most of them one event counts for: a mouse's notch is 100 or more. */
const WHEEL_ZOOM = 0.006;
const WHEEL_ZOOM_MOST = 80;

/** What a line of a wheel that counts lines is worth. */
const LINE_PIXELS = 30;

/** The view under two fingers: what each holds is under it, as near as the zoom limits let it. */
const pinchedView = (view: View, [a, b]: readonly [Finger, Finger]): View => {
  const apart = distance(a.held, b.held);
  if (apart === 0) return view;
  const zoom = limitedZoom(distance(a.at, b.at) / apart, view.zoom);
  const between = (p: Point, q: Point) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
  return viewHolding(between(a.held, b.held), between(a.at, b.at), zoom);
};

const isOnlySelected = ({ selected }: CanvasState, id: string): boolean =>
  selected.length === 1 && selected[0] === id;

/** `card` when its content is what scrolls: it alone is selected, and shows its content. */
const scrolledIn = (state: CanvasState, card: string | undefined): string | undefined =>
  card !== undefined &&
  isOnlySelected(state, card) &&
  (state.detail === "content" || isWrittenIn(state, card))
    ? card
    : undefined;

type Down = Extract<CanvasEvent, { type: "down" }>;

/** Whether edges and groups are there to be taken hold of, which only an edited canvas has them for. */
const canSelect = ({ allowed, editing }: CanvasState): boolean =>
  allowed !== "none" && editing !== undefined;

/** The dots an edge can be drawn from now: those of the only card or group selected, and of the card the mouse is on. */
export const dotsShown = (state: CanvasState): readonly Dot[] => {
  if (!takesHandles(state)) return [];
  const { canvas, view, selected, pointed } = state;
  const owners = new Set([selected.length === 1 ? selected[0] : undefined, pointed?.dotsOf]);
  return [...owners].flatMap((id) => {
    const node = id === undefined ? undefined : nodeById(canvas, id);
    return node === undefined ? [] : dotsAround(canvas, view, node);
  });
};

/** The ends of the only edge selected, to be taken elsewhere. */
export const handlesShown = (state: CanvasState): readonly EdgeHandle[] => {
  const [id, ...others] = state.selected;
  return id === undefined || others.length > 0 || !takesHandles(state)
    ? []
    : endsOf(state.canvas, state.view, id);
};

const takesHandles = (state: CanvasState): boolean =>
  canAdd(state) &&
  !isWriting(state) &&
  state.extending === undefined &&
  state.flight === undefined &&
  (state.gesture.kind === "idle" || state.gesture.kind === "pressed");

/**
 * What a press or a mouse at the screen point `at` is on, from what lies on
 * top: a text the screen says is there, a card, the line of an edge, or the
 * border of a group. What is inside a group is empty canvas: for what a click
 * and a drag do there, see `Inside` and `isInSelectedGroup`.
 */
export const thingAt = (
  state: CanvasState,
  at: Point,
  named: string | undefined,
): string | undefined => {
  const { canvas, view } = state;
  if (!canSelect(state)) return cardAt(canvas, toCanvas(view, at))?.id;
  if (named !== undefined && isOnCanvas(canvas, named)) return named;
  return (
    cardAt(canvas, toCanvas(view, at))?.id ?? edgeAt(canvas, view, at) ?? groupAt(canvas, view, at)
  );
};

/** Whether the canvas point `at` is inside a group that is selected. */
const isInSelectedGroup = ({ canvas, selected }: CanvasState, at: Point): boolean =>
  selected.some((id) => {
    const node = nodeById(canvas, id);
    return node !== undefined && !isCard(node) && contains(node.rect, at);
  });

/** What a drag from a press at `at`, on `thing`, does to the canvas; undefined when it moves the view, or scrolls a card. */
const dragFrom = (
  state: CanvasState,
  { at, touch, held, named, newEdge }: Down,
  thing: string | undefined,
): Drag | undefined => {
  const { canvas, view, selected, detail } = state;
  // A finger only looks around.
  if (touch || !canSelect(state)) return undefined;
  if (canAdd(state)) {
    const end = handleAt(handlesShown(state), at);
    if (end !== undefined) {
      return { kind: "reconnecting", id: end.edge, ids: [end.edge], end: end.end };
    }
    const dot = newEdge === undefined ? undefined : handleAt(dotsShown(state), at);
    if (dot !== undefined && newEdge !== undefined) {
      return {
        kind: "connecting",
        id: newEdge,
        ids: [newEdge],
        from: { node: dot.node, side: dot.side },
      };
    }
    // A name lies over the border of its group.
    const grip = named === undefined ? gripAt(canvas, view, selected, at) : undefined;
    if (grip !== undefined) return { kind: "resizing", ...grip };
    const moving = (chosen: readonly string[]): Drag => ({
      kind: "moving",
      ids: withContents(canvas, chosen),
      chosen,
    });
    const node = thing === undefined ? undefined : nodeById(canvas, thing);
    if (node !== undefined && selected.includes(node.id)) return moving(selected);
    // As blocks, cards fill the canvas: dragging moves the view there but from those selected.
    const isGround = node === undefined || (isCard(node) && detail === "blocks");
    if (!isGround) return moving(held.shift ? [...selected, node.id] : [node.id]);
    if (!held.shift && isInSelectedGroup(state, toCanvas(view, at))) return moving(selected);
  }
  return held.shift ? { kind: "selecting" } : undefined;
};

/** What a click selects where a drag from there does `drag`: what it holds, though it lies over something else. */
const heldBy = (drag: Drag | undefined, thing: string | undefined): string | undefined => {
  switch (drag?.kind) {
    case "resizing":
    case "reconnecting":
      return drag.id;
    case "connecting":
      return drag.from.node;
    case "moving":
    case "selecting":
    case "adding":
    case undefined:
      return thing;
    default:
      return unreachable(drag);
  }
};

const down = (before: CanvasState, event: Extract<CanvasEvent, { type: "down" }>): CanvasState => {
  const state = finished(before);
  const { gesture } = state;
  const finger = {
    pointer: event.pointer,
    at: event.at,
    held: toCanvas(state.view, event.at),
  };
  // On a touch screen Safari tells of a pinch both ways: the fingers are what counts.
  if (gesture.kind === "idle" || gesture.kind === "zooming") {
    const under = event.touch
      ? cardAt(state.canvas, finger.held)?.id
      : thingAt(state, event.at, event.named);
    const drag = dragFrom(state, event, under);
    const card = heldBy(drag, under);
    const group =
      card === undefined && canSelect(state)
        ? innermostGroupAt(state.canvas, finger.held)?.id
        : undefined;
    const inside = group === undefined ? undefined : { group, endsWriting: isWriting(before) };
    const scrolls = event.touch ? scrolledIn(state, event.scrollable?.card) : undefined;
    return {
      ...state,
      flight: undefined,
      gesture: {
        ...finger,
        kind: "pressed",
        card,
        inside,
        scrolls: scrolls === undefined ? undefined : event.scrollable,
        press: drag && {
          drag,
          start: finger.held,
          before: state.selected,
          card,
          inside,
          adding: event.held.shift,
          box: state.allowed === "all" && !event.held.shift ? event.box : undefined,
        },
      },
    };
  }
  // A second finger makes a pinch of whatever the first was doing; more of them do nothing.
  if (
    !event.touch ||
    gesture.kind === "pinching" ||
    isDragging(gesture) ||
    gesture.pointer === event.pointer
  ) {
    return state;
  }
  const first = regrabbed(state.view, gesture);
  return { ...state, gesture: { kind: "pinching", fingers: [first, finger] } };
};

/** The press of a drag that adds a card, while nothing else goes on. */
const taken = (
  before: CanvasState,
  { pointer, at, card }: Extract<CanvasEvent, { type: "take" }>,
): CanvasState => {
  if (!canAdd(before) || before.gesture.kind !== "idle") return before;
  const state = finished(before);
  const start = toCanvas(state.view, at);
  return {
    ...state,
    flight: undefined,
    gesture: {
      kind: "pressed",
      pointer,
      at,
      held: start,
      card: undefined,
      inside: undefined,
      scrolls: undefined,
      press: {
        drag: { kind: "adding", ids: [card.id], card, from: at },
        start,
        before: state.selected,
        card: undefined,
        inside: undefined,
        adding: false,
      },
    },
  };
};

/** The new card `id` is to be as large as `size`: about the same middle when it was just added, or joined where it is by the edge added with it, in that same step. */
const sizedTo = (
  state: CanvasState,
  { card: id, size }: Extract<CanvasEvent, { type: "sized" }>,
): CanvasState => {
  const { editing } = state;
  const carried = carriedCard(state);
  if (carried?.id === id) {
    return withCarried(state, { ...carried, rect: { ...carried.rect, ...size } });
  }
  const node = nodeById(state.canvas, id);
  // Something was done since: it is as it is.
  if (node === undefined || editing?.going?.of !== addingStep(id)) return state;
  // In that step no other edge came to it.
  const side = edgesAt(state.canvas, id).find(({ to }) => to.node === id)?.to.side;
  const rect =
    side === undefined
      ? rectAround(centerOf(node.rect), size)
      : joinedAt(sideMiddle(node.rect, side), side, size);
  return withEdits(state, [{ type: "changeNode", id, to: { rect } }], editing.going);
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
    case "moving":
    case "resizing":
    case "selecting":
    case "adding":
    case "connecting":
    case "reconnecting":
      return gesture.pointer === pointer ? dragTo(state, gesture, gesture.press, at) : state;
    case "pressed":
      if (gesture.pointer === pointer && gesture.press !== undefined) {
        return dragTo(state, gesture, gesture.press, at);
      }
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

/** Shift and a click adds a card, or takes it out again; past them all it is a slip. */
const toggled = (state: CanvasState, card: string | undefined): CanvasState => {
  if (card === undefined) return { ...state, click: undefined };
  const others = state.selected.filter((id) => id !== card);
  const selected = others.length < state.selected.length ? others : [...others, card];
  return { ...state, selected, click: undefined };
};

/** What a click on nothing leaves selected: the group it is inside of, or what was where it only ended what was written. */
const selectedInside = ({ canvas, selected }: CanvasState, inside: Inside | undefined) => {
  if (inside === undefined || !isOnCanvas(canvas, inside.group)) return [];
  return inside.endsWriting ? selected : [inside.group];
};

/** What opening `id` asks for: a card is opened, the text of an edge or a group written. */
const opening = (state: CanvasState, id: string): Asks | undefined => {
  if (cardById(state.canvas, id) !== undefined) return { open: id };
  return canAdd(state) && labelOf(state.canvas, id) !== undefined ? { label: id } : undefined;
};

const clicked = (
  state: CanvasState,
  card: string | undefined,
  { at, time }: { readonly at: Point; readonly time: number },
  press: Pick<DragPress, "inside"> & Partial<Pick<DragPress, "adding" | "box">>,
): CanvasState => {
  const { adding = false, box, inside } = press;
  if (box !== undefined) return { ...state, click: undefined, asks: { tick: box } };
  if (adding) return toggled(state, card ?? (inside?.endsWriting ? undefined : inside?.group));
  const last = state.click;
  const twice = last !== undefined && last.card === card && time - last.time <= DOUBLE_CLICK_MS;
  if (card === undefined) {
    const adds =
      twice && distance(last.at, at) <= DOUBLE_CLICK_DISTANCE && canAdd({ ...state, selected: [] });
    return {
      ...state,
      selected: adds ? [] : selectedInside(state, inside),
      click: adds ? undefined : { card, at, time },
      asks: adds ? { addText: toCanvas(state.view, at) } : undefined,
    };
  }
  return {
    ...state,
    selected: [card],
    click: twice ? undefined : { card, at, time },
    asks: twice ? opening(state, card) : undefined,
  };
};

/** What a drag comes to where the pointer is now. */
const previewIn = (state: CanvasState, { press, at }: Dragging): DragPreview => {
  const { canvas, view, size } = state;
  const inside = contains({ x: 0, y: 0, ...size }, at);
  const accepted = inside && (press.drag.kind !== "adding" || canAdd(state));
  return previewOf({ canvas, view, detail: state.detail }, press, toCanvas(view, at), accepted);
};

/** What was pressed beside the canvas was let go right there: the click is the browser's to make. */
const leftToClick = (state: CanvasState): CanvasState => ({
  ...cancelled(state),
  asks: { letClick: true },
});

/** The edge drawn was let go on empty canvas, at `to`: what card it goes to is asked. */
const extendedFrom = (state: CanvasState, drag: Drag, to: Point): CanvasState => {
  const from = drag.kind === "connecting" ? nodeById(state.canvas, drag.from.node) : undefined;
  return drag.kind !== "connecting" || from === undefined
    ? cancelled(state)
    : { ...cancelled(state), extending: extendingFrom(drag.id, drag.from, from.rect, to) };
};

/**
 * A drag is let go: a click where it is no farther from what was pressed
 * than a click may be, wherever it went between; else what it comes to, in
 * one step.
 */
const letGo = (state: CanvasState, gesture: Dragging, time: number): CanvasState => {
  const { press, at } = gesture;
  if (draggedBy(state, press, at) <= DRAG_DISTANCE) {
    if (press.drag.kind === "adding") return leftToClick(state);
    return clicked(cancelled(state), press.card, { at, time }, press);
  }
  const preview = previewIn(state, gesture);
  if (!preview.accepted) return cancelled(state);
  if (preview.extends === true) return extendedFrom(state, press.drag, toCanvas(state.view, at));
  const done = { ...state, gesture: IDLE, click: undefined };
  const edits = editsOf(preview);
  if (edits.length === 0) return done;
  const { adds } = preview;
  const made = withEdits(done, edits, adds && { of: addingStep(adds.id), time: 0 });
  // Too far away for the file to hold.
  if (made === done && preview.rects.some(({ id, rect }) => !isAt(state.canvas, id, rect))) {
    return cancelled(state);
  }
  return adds === undefined && preview.line === undefined
    ? made
    : { ...made, selected: stillSelected({ ...made, selected: preview.ids }, made.canvas) };
};

const isAt = (canvas: Canvas, id: string, { x, y, width, height }: Rect): boolean => {
  const is = nodeById(canvas, id)?.rect;
  return is?.x === x && is.y === y && is.width === width && is.height === height;
};

const up = (state: CanvasState, event: Extract<CanvasEvent, { type: "up" }>): CanvasState => {
  // Where it is let go counts as well: the browser may tell of no move before it.
  const last = moved(state, event);
  const { gesture } = last;
  switch (gesture.kind) {
    case "idle":
    case "zooming":
      return last;
    case "moving":
    case "resizing":
    case "selecting":
    case "adding":
    case "connecting":
    case "reconnecting":
      return gesture.pointer === event.pointer ? letGo(last, gesture, event.time) : last;
    case "pressed": {
      if (gesture.pointer !== event.pointer) return last;
      const { press } = gesture;
      if (press?.drag.kind === "adding") return leftToClick(last);
      return clicked(
        { ...last, gesture: IDLE },
        press?.card ?? gesture.card,
        event,
        press ?? gesture,
      );
    }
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

const isPartOf = (gesture: Gesture, pointer: number): boolean => {
  switch (gesture.kind) {
    case "idle":
    case "zooming":
      return false;
    case "moving":
    case "resizing":
    case "selecting":
    case "adding":
    case "connecting":
    case "reconnecting":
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
  // During a drag it moves the canvas under what is dragged, whatever that is over.
  const scrolls = isDragging(state.gesture) ? undefined : scrolledIn(state, event.scrollable);
  if (scrolls !== undefined) return { ...state, asks: { scroll: scrolls } };
  return withView(state, panBy(state.view, dx, dy));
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

/** The arrow key towards `x`, `y`: it moves what is selected, or with nothing selected the view. */
const arrow = (
  state: CanvasState,
  { x, y }: Point,
  { time, held }: Extract<CanvasEvent, { type: "key" }>,
): CanvasState => {
  const { canvas, selected, allowed, view, editing } = state;
  const nodes = selected.filter((id) => nodeById(canvas, id) !== undefined);
  if (nodes.length === 0 || allowed !== "all" || editing === undefined) {
    return withView(state, panBy(view, x * ARROW_STEP, y * ARROW_STEP));
  }
  const far = held.shift ? NUDGE_FAR : NUDGE;
  const by = { x: x * far, y: y * far };
  const of = `arrows ${nodes.join(" ")}`;
  // Key after key it is one move, and so one step, of what lay in the groups at the first.
  const { going } = editing;
  const goesOn = going?.of === of && time - going.time <= SAME_STEP_MS;
  const ids = (goesOn ? going.ids : undefined) ?? withContents(canvas, nodes);
  const moving = ids.flatMap((id) => nodeById(canvas, id) ?? []);
  return placedByKey(state, moving, (rect) => movedBy(rect, by), { of, time, ids });
};

/** `nodes` each where `placed` has it, by a key: followed there when they were all in sight. */
const placedByKey = (
  state: CanvasState,
  nodes: readonly CanvasNode[],
  placed: (rect: Rect) => Rect,
  repeated: Repeated,
): CanvasState => {
  const { view, size } = state;
  const places = nodes.map(({ id, rect }) => ({ id, rect: placed(rect) }));
  const edits = places.map(({ id, rect }): CanvasEdit => ({
    type: "changeNode",
    id,
    to: { rect },
  }));
  const next = withEdits(state, edits, repeated);
  const from = boundsOf(nodes.map(({ rect }) => rect));
  const to = boundsOf(places.map(({ rect }) => rect));
  const leaves =
    from !== undefined && to !== undefined && showsAll(view, size, from) && next !== state;
  return leaves ? withView(next, revealing(view, size, to, REVEAL_MARGIN)) : next;
};

/** What the keys that resize are about: the only thing selected, where it may be changed. */
export const resizedByKeys = (state: CanvasState): CanvasNode | undefined => {
  const [id, ...others] = state.selected;
  if (id === undefined || others.length > 0) return undefined;
  return state.allowed === "all" && state.editing !== undefined
    ? nodeById(state.canvas, id)
    : undefined;
};

/** How far each key moves the bottom right corner. */
const STRETCHES: Readonly<Record<ResizingKey, Point>> = {
  wider: { x: NUDGE, y: 0 },
  narrower: { x: -NUDGE, y: 0 },
  taller: { x: 0, y: NUDGE },
  shorter: { x: 0, y: -NUDGE },
};

/** The only thing selected a step larger or smaller, as a drag of its bottom right corner would make it. */
const stretchedBy = (state: CanvasState, key: ResizingKey, time: number): CanvasState => {
  const node = resizedByKeys(state);
  if (node === undefined) return state;
  const repeated = { of: `size ${node.id}`, time };
  return placedByKey(state, [node], (rect) => resized(rect, "se", STRETCHES[key]), repeated);
};

/** The last step undone, or done again; nothing can be once a change made elsewhere is in the way. */
const step = (state: CanvasState, way: "undo" | "redo"): CanvasState => {
  if (state.editing === undefined) return state;
  const done = stepped(state.editing, way);
  return done._tag === "Ok"
    ? withEditing(state, done.value)
    : { ...state, editing: forgetting(state.editing), asks: { say: "cannotUndo" } };
};

const editingKey = (state: CanvasState, key: EditingKey): CanvasState => {
  switch (key) {
    case "undo":
    case "redo":
      return step(state, key);
    case "selectAll":
      return { ...state, selected: state.canvas.nodes.map(({ id }) => id) };
    case "remove":
      return withEdits(state, removing(state.canvas, state.selected));
    default:
      return unreachable(key);
  }
};

/** The keys that only change what is seen of the canvas. */
const MOVES_VIEW: ReadonlySet<CanvasKey> = new Set(["zoomIn", "zoomOut", "fit"]);

/** The only thing selected, when that is an edge or a group: nothing of it has the focus after a press. */
const onlyLabelled = ({ canvas, selected }: CanvasState): string | undefined => {
  const [id, ...others] = selected;
  return id !== undefined && others.length === 0 && cardById(canvas, id) === undefined
    ? id
    : undefined;
};

const pressedKey = (
  state: CanvasState,
  event: Extract<CanvasEvent, { type: "key" }>,
): CanvasState => {
  const { key, card, time } = event;
  // In the middle of a drag there is only calling it off.
  if (isDragging(state.gesture) && key !== "escape") return state;
  // What is written in has its own keys: these come from a button or the command palette.
  if (isWriting(state) && !MOVES_VIEW.has(key)) {
    const done = finished(state);
    return key === "escape" ? done : pressedKey(done, event);
  }
  const middle = { x: state.size.width / 2, y: state.size.height / 2 };
  switch (key) {
    case "escape":
      if (state.extending !== undefined) return finished(state);
      return state.gesture.kind === "idle" ? { ...state, selected: [] } : cancelled(state);
    case "up":
      return arrow(state, { x: 0, y: -1 }, event);
    case "down":
      return arrow(state, { x: 0, y: 1 }, event);
    case "left":
      return arrow(state, { x: -1, y: 0 }, event);
    case "right":
      return arrow(state, { x: 1, y: 0 }, event);
    case "pageUp":
      return paged(state, card, -1);
    case "pageDown":
      return paged(state, card, 1);
    case "start":
      return paged(state, card, -Infinity);
    case "end":
      return paged(state, card, Infinity);
    case "open":
      return { ...state, asks: opening(state, card ?? onlyLabelled(state) ?? "") };
    case "select":
      return card === undefined ? state : { ...state, selected: [card] };
    case "toggle":
      if (card === undefined) return state;
      // Where nothing is edited, there is nothing to do with several.
      return state.allowed === "none" || state.editing === undefined
        ? { ...state, selected: [card] }
        : toggled(state, card);
    case "wider":
    case "narrower":
    case "taller":
    case "shorter":
      return state.gesture.kind === "idle" ? stretchedBy(state, key, time) : state;
    case "zoomIn":
      return onWay(state, (view) => zoomAt(view, middle, ZOOM_STEP), time);
    case "zoomOut":
      return onWay(state, (view) => zoomAt(view, middle, 1 / ZOOM_STEP), time);
    case "fit":
      return onWay(state, () => fitOf(state.canvas, state.size), time);
    case "undo":
    case "redo":
    case "selectAll":
    case "remove":
      return state.allowed === "none" || state.gesture.kind !== "idle"
        ? state
        : editingKey(state, key);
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

/** The file is another now, by a change made elsewhere; a drag goes on with what is still there. */
const readAgain = (
  state: CanvasState,
  { canvas, document }: Extract<CanvasEvent, { type: "canvas" }>,
): CanvasState => {
  const { editing } = state;
  // With no document there is no file to write to.
  const { writing, goesOn: isCardSame } =
    document === undefined ? { writing: undefined, goesOn: false } : writingAfter(state, canvas);
  const { labelling, goesOn: isLabelSame } =
    document === undefined
      ? { labelling: undefined, goesOn: false }
      : labellingAfter(state, canvas);
  const goesOn = isCardSame || isLabelSame;
  const next = {
    ...state,
    canvas,
    writing,
    labelling,
    editing:
      document === undefined
        ? undefined
        : editing === undefined
          ? startEditing(document)
          : changedElsewhere(editing, document, goesOn),
  };
  return { ...next, selected: stillSelected(next, canvas) };
};

/** Another view of the canvas has it, and its steps, so now: what goes on here goes on with what is still there. */
const sharedWith = (
  state: CanvasState,
  { canvas, editing }: Extract<CanvasEvent, { type: "shared" }>,
): CanvasState => {
  if (canvas === state.canvas && editing === state.editing) return state;
  const next = {
    ...state,
    canvas,
    editing,
    writing: editing && writingAfter(state, canvas).writing,
    labelling: editing && labellingAfter(state, canvas).labelling,
  };
  return { ...next, selected: stillSelected(next, canvas) };
};

/** The card whose name is said for a mouse at `at`: one drawn as a block, while nothing moves. */
const hoveredAt = (state: CanvasState, at: Point | undefined): CanvasState["hovered"] => {
  if (at === undefined || state.detail !== "blocks") return undefined;
  if (state.gesture.kind !== "idle" || state.flight !== undefined) return undefined;
  const card = cardAt(state.canvas, toCanvas(state.view, at))?.id;
  return card === undefined ? undefined : { card, at };
};

/** By which border a mouse at `at` would resize what is selected, while nothing is going on. */
const gripUnder = (state: CanvasState, at: Point | undefined): Grip | undefined =>
  at === undefined || state.gesture.kind !== "idle" || state.allowed !== "all" || isWriting(state)
    ? undefined
    : gripAt(state.canvas, state.view, state.selected, at)?.grip;

/** What a mouse at `at` rests on, with the text `named` there; the same object as before where it is the same. */
const pointedAt = (
  state: CanvasState,
  at: Point | undefined,
  named: string | undefined,
): Pointed | undefined => {
  const { gesture, canvas, view, detail, pointed: before } = state;
  // A press has not taken it anywhere yet.
  if (gesture.kind === "pressed" && at !== undefined) return before;
  if (at === undefined || gesture.kind !== "idle" || state.flight !== undefined) return undefined;
  if (!canSelect(state) || isWriting(state)) return undefined;
  const card = cardAt(canvas, toCanvas(view, at));
  const last = before?.dotsOf === undefined ? undefined : nodeById(canvas, before.dotsOf);
  const near = last !== undefined && isAroundDots(view, last, at) ? last.id : undefined;
  const dotsOf =
    !canAdd(state) || detail === "blocks" ? undefined : card === undefined ? near : card.id;
  const seen = { ...state, pointed: { on: undefined, dotsOf } };
  const handle = handleAt([...handlesShown(seen), ...dotsShown(seen)], at);
  const thing = handle === undefined ? thingAt(state, at, named) : undefined;
  const isHeldInside =
    canAdd(state) &&
    (card === undefined || detail === "blocks") &&
    isInSelectedGroup(state, toCanvas(view, at));
  const on =
    handle !== undefined
      ? "dot"
      : thing === undefined || cardById(canvas, thing) !== undefined
        ? isHeldInside
          ? "inside"
          : undefined
        : edgeById(canvas, thing) === undefined
          ? "group"
          : "edge";
  if (on === undefined && dotsOf === undefined) return undefined;
  return before?.on === on && before?.dotsOf === dotsOf ? before : { on, dotsOf };
};

/** `state` with what follows from the rest of it, the same objects as in `before` where that is the same. */
const derived = (before: CanvasState, state: CanvasState): CanvasState => {
  const { canvas, view, gesture, size } = state;
  if (!isDragging(gesture)) {
    const draft = draftOn(canvas, state.writing);
    const same = before.canvas === canvas && draftOn(canvas, before.writing) === draft;
    const edge = state.writing?.edge;
    const shown =
      draft === undefined
        ? canvas
        : {
            ...canvas,
            nodes: [...canvas.nodes, draft],
            edges: edge === undefined ? canvas.edges : [...canvas.edges, edge],
          };
    const isDrawn = same && !isDragging(before.gesture);
    return { ...state, preview: undefined, shown: isDrawn ? before.shown : shown };
  }
  if (
    before.gesture === gesture &&
    before.canvas === canvas &&
    before.view === view &&
    before.size === size
  ) {
    return state;
  }
  const preview = previewIn(state, gesture);
  return { ...state, preview, shown: canvasWith(canvas, preview) };
};

/** Nothing is asked of an edge any more that can no longer be: the card it comes from is gone, or nothing may be added. */
const stillExtending = (state: CanvasState): CanvasState =>
  state.extending === undefined ||
  (canAdd(state) && nodeById(state.canvas, state.extending.from.node) !== undefined)
    ? state
    : { ...state, extending: undefined };

/** The state `event` brings `state` to. */
export const stepCanvas = (before: CanvasState, event: CanvasEvent): CanvasState => {
  const next = stillExtending(handled(before, event));
  const detail = detailAt(next.view.zoom, before.detail);
  const still = next.view === before.view && next.canvas === before.canvas;
  const resting = still && next.gesture.kind === "idle";
  const hovering = event.type === "hover";
  const hovered = hovering
    ? hoveredAt({ ...next, detail }, event.at)
    : resting
      ? before.hovered
      : undefined;
  const grip = hovering
    ? gripUnder(next, event.at)
    : resting && next.selected === before.selected
      ? before.grip
      : undefined;
  const pointed = hovering
    ? pointedAt({ ...next, detail }, event.at, event.named)
    : still && !isDragging(next.gesture)
      ? before.pointed
      : undefined;
  const same =
    next === before ||
    (next.canvas === before.canvas &&
      next.view === before.view &&
      next.size === before.size &&
      next.gesture === before.gesture &&
      next.writing === before.writing);
  if (
    same &&
    detail === next.detail &&
    hovered === next.hovered &&
    grip === next.grip &&
    pointed === next.pointed
  ) {
    return next;
  }
  return derived(before, { ...next, detail, hovered, grip, pointed });
};

const handled = (before: CanvasState, event: CanvasEvent): CanvasState => {
  const state = before.asks === undefined ? before : { ...before, asks: undefined };
  switch (event.type) {
    case "down":
      return down(state, event);
    case "take":
      return taken(state, event);
    case "sized":
      return sizedTo(state, event);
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
      return revealed(
        state,
        nodeById(state.canvas, event.node)?.rect ?? middleOfEdge(state.canvas, event.node),
      );
    case "reveal":
      return revealed(state, event.rect);
    case "goTo":
      return wentTo(finished(state), event.node, event.time);
    case "tick":
      return ticked(state, event.time);
    case "resize":
      return { ...state, size: event.size };
    case "canvas":
      return readAgain(state, event);
    case "shared":
      return sharedWith(state, event);
    case "edit": {
      const next = withEdits(finished(state), event.edits, event.repeated);
      return event.select === undefined || next === state
        ? next
        : { ...next, selected: event.select };
    }
    case "write":
      return writes(state, event.card, event.time);
    case "addText":
      return addsText(state, event.card, event.edge, event.time);
    case "extend": {
      const { extending } = state;
      const { adds, settled } = event;
      return extending === undefined || (extending.adds === adds && extending.settled === settled)
        ? state
        : { ...state, extending: { ...extending, adds, settled } };
    }
    case "extendNot":
      return state.extending === undefined ? state : { ...state, extending: undefined };
    case "typed":
      return typed(state, event.text);
    case "label":
      return labels(state, event.id, event.time);
    case "labelled":
      return labelled(state, event.text);
    case "finish":
      return finished(state);
    case "filesMoved":
      return state.editing === undefined
        ? state
        : withEditing(
            event.stepsOnly === true ? state : writingAfterMove(state, event.move),
            filesMovedIn(state.editing, event.move, {
              goesOn: isWriting(state),
              stepsOnly: event.stepsOnly === true,
            }),
          );
    case "carriedMoved": {
      const card = carriedCard(state);
      const file = card && event.movedTo(card.file);
      return card === undefined || file === undefined
        ? state
        : withCarried(state, { ...card, file });
    }
    case "filesGone": {
      const card = carriedCard(state);
      const rest = card !== undefined && event.isGone(card.file) ? cancelled(state) : state;
      return rest.editing === undefined
        ? rest
        : withEditing(rest, filesGoneFrom(rest.editing, event.isGone));
    }
    case "forgetSteps":
      return state.editing === undefined ? state : { ...state, editing: forgetting(state.editing) };
    case "allow":
      if (event.allowed === state.allowed) return state;
      return {
        ...(isDragging(state.gesture)
          ? cancelled(state)
          : event.allowed === "none"
            ? finished(state)
            : state),
        allowed: event.allowed,
      };
    case "select":
      return isDragging(state.gesture) ? state : { ...finished(state), selected: event.ids };
    default:
      return unreachable(event);
  }
};
