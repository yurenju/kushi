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
import type { CanvasDocument, CanvasEdit, MovedTo } from "./canvas-document.ts";
import {
  type Canvas,
  type CanvasNode,
  type FileCard,
  isCard,
  type TextCard,
} from "./canvas-file.ts";
import { detailAt, type DetailLevel } from "./detail.ts";
import {
  type Box,
  canvasWith,
  type Drag,
  type DragKind,
  type DragPress,
  type DragPreview,
  editsOf,
  type Grip,
  gripAt,
  movedBy,
  previewOf,
  resized,
  selectedBy,
} from "./drags.ts";
import {
  type CanvasEditing,
  changedElsewhere,
  edited,
  filesGoneFrom,
  filesMovedIn,
  forgetting,
  type Repeated,
  SAME_STEP_MS,
  startEditing,
  stepEnded,
  stepped,
  takenBack,
} from "./editing.ts";
import {
  boundsOf,
  centerOf,
  contains,
  distance,
  type Point,
  type Rect,
  rectAround,
  type Size,
} from "./geometry.ts";
import { type Labelling, labelEdit, labelIn, labellingStep, labelOf } from "./labelling.ts";
import {
  cardAt,
  cardById,
  edgeById,
  isOnCanvas,
  nodeById,
  placedEdges,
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
  namePlace,
} from "./pointing.ts";
import {
  centeredOn,
  fittingZoom,
  fitView,
  limitedZoom,
  panBy,
  revealing,
  showsAll,
  toCanvas,
  toScreen,
  type View,
  viewBetween,
  viewHolding,
  zoomAt,
} from "./viewport.ts";
import { draftOn, type Writing, writingStep } from "./writing.ts";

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
  /** Opens the card with the focus; writes the text of an edge or the name of a group with it, or of the only one selected. */
  | "open"
  /** Selects the card, the group or the edge with the focus. */
  | "select"
  /** Selects it besides what is selected, or takes it out again. */
  | "toggle"
  | ResizingKey
  | "zoomIn"
  | "zoomOut"
  /** Shows all of it (看全部). */
  | "fit"
  | EditingKey;

/** The keys that make the only thing selected larger or smaller: its right side or its bottom moves. */
export type ResizingKey = "wider" | "narrower" | "taller" | "shorter";

/** The keys that edit, or select what is to be edited: nothing where the canvas is only looked at. */
export type EditingKey = "undo" | "redo" | "selectAll" | "remove";

/**
 * What may be done on the canvas now: `all`; `less`, only what makes its
 * file smaller, or what it was (it is over the size limit); or `none`, it is
 * only looked at.
 */
export type Allowed = "all" | "less" | "none";

type Told = { readonly time: number; readonly held: HeldKeys };
type PointerTold = Told & { readonly pointer: number; readonly at: Point };

export type CanvasEvent =
  | (PointerTold & {
      readonly type: "down";
      readonly touch: boolean;
      /** The card under it whose content is taller than it, if one is, and how far that is scrolled, in canvas pixels. */
      readonly scrollable: Scrollable | undefined;
      /** The box under it that a click ticks. */
      readonly box?: Box | undefined;
      /** The group whose name, or the edge whose text, is under it: only the screen knows how far a text goes. */
      readonly named?: string | undefined;
      /** What an edge drawn from here is to have as its id; without one none is. */
      readonly newEdge?: string;
    })
  /** A mouse pressed what stands for a file in a list beside the canvas, at the screen point `at`: dragged, it adds `card`. */
  | {
      readonly type: "take";
      readonly pointer: number;
      readonly at: Point;
      readonly card: FileCard;
    }
  /** How large the new card `card` is to be, once that is known: on its way, or just added. */
  | { readonly type: "sized"; readonly card: string; readonly size: Size }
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
  | {
      readonly type: "hover";
      readonly at: Point | undefined;
      /** As with a press. */
      readonly named?: string | undefined;
    }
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
  /** A key pressed on the canvas, or its button; `card` has the focus, or for the keys that select and open, that or a group or an edge. */
  | (Told & { readonly type: "key"; readonly key: CanvasKey; readonly card: string | undefined })
  /** The keyboard brought the focus to a card, a group or an edge. */
  | { readonly type: "focus"; readonly node: string }
  /** Something is typed at `rect`, on the canvas: it is brought into sight. */
  | { readonly type: "reveal"; readonly rect: Rect }
  /** A card or a group was chosen from those found (找卡片): it is gone to, and a card selected. */
  | { readonly type: "goTo"; readonly node: string; readonly time: number }
  /** Time goes on while the view is on its way (`flight`). */
  | { readonly type: "tick"; readonly time: number }
  | { readonly type: "resize"; readonly size: Size }
  /** The file was read again; with no `document`, it is not to be edited. */
  | {
      readonly type: "canvas";
      readonly canvas: Canvas;
      readonly document?: CanvasDocument | undefined;
    }
  /** Edits as one step, asked for by a button or a menu, or by what is typed; then `select` is selected, if given. */
  | {
      readonly type: "edit";
      readonly edits: readonly CanvasEdit[];
      readonly select?: readonly string[];
      readonly repeated?: Repeated;
    }
  /** The text card `card` is to be written in, or `card`, a new one, is added to be: at `time`. */
  | { readonly type: "write"; readonly card: string; readonly time: number }
  | { readonly type: "addText"; readonly card: TextCard; readonly time: number }
  /** The card being written in has this text now. */
  | { readonly type: "typed"; readonly text: string }
  /** The text of the edge, or the name of the group, `id` is to be written: at `time`. */
  | { readonly type: "label"; readonly id: string; readonly time: number }
  /** It is this now. */
  | { readonly type: "labelled"; readonly text: string }
  /** No more is written in it. Any press on the canvas says so too: one in the card itself is its editor's. */
  | { readonly type: "finish" }
  /** Files of the vault moved: the canvas names them where they are now. */
  | { readonly type: "filesMoved"; readonly movedTo: MovedTo }
  /** Files are gone from where they were, nobody knows where to: no step puts one back on the canvas. */
  | { readonly type: "filesGone"; readonly isGone: (file: string) => boolean }
  /** What was done can no longer be undone. */
  | { readonly type: "forgetSteps" }
  | { readonly type: "allow"; readonly allowed: Allowed }
  /** These are selected: the one a menu was opened on. */
  | { readonly type: "select"; readonly ids: readonly string[] };

type Scrollable = { readonly card: string; readonly top: number };

type Finger = {
  readonly pointer: number;
  readonly at: Point;
  /** The canvas point under it. */ readonly held: Point;
};

/** A drag that does something to the canvas (`drags.ts`), shown as `CanvasState.preview`. */
export type Dragging = {
  readonly kind: DragKind;
  readonly pointer: number;
  readonly at: Point;
  readonly press: DragPress;
};

export type Gesture =
  | { readonly kind: "idle" }
  /** Down, and not yet far enough to be a drag: let go here, it is a click. */
  | (Finger & {
      readonly kind: "pressed";
      /** What a click here selects: a card, a group or an edge. */
      readonly card: string | undefined;
      /** The content a drag from here scrolls; it moves the canvas when there is none. */
      readonly scrolls: Scrollable | undefined;
      /** What a drag from here does to the canvas; undefined when it moves the view. */
      readonly press: DragPress | undefined;
    })
  | Dragging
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
  /** To write the text of this edge, or the name of this group (`label`). */
  | { readonly label: string }
  /** To add a text card here, a canvas point, and write in it (`addText`). */
  | { readonly addText: Point }
  /** To let the browser make its click of what was pressed in a list beside the canvas: it was no drag. */
  | { readonly letClick: true }
  /** To tick this box, or take the tick away. */
  | { readonly tick: Box }
  /** To let the browser scroll this card's content. */
  | { readonly scroll: string }
  /** To scroll this card's content to `top`, in canvas pixels from its start, as near as it goes. */
  | { readonly scrollTo: string; readonly top: number }
  /** To scroll this card's content by as many pages; to its start or end by infinitely many. */
  | { readonly scrollBy: string; readonly pages: number }
  /** To say that nothing done before can be undone: it was changed elsewhere. */
  | { readonly say: "cannotUndo" };

/** What a mouse rests on besides the content of a card. */
export type Pointed = {
  /** What a press there takes hold of. */
  readonly on: "dot" | "edge" | "group" | undefined;
  /** The card that shows its dots, as the mouse is on it or on its way to one of them. */
  readonly dotsOf: string | undefined;
};

export type CanvasState = {
  readonly canvas: Canvas;
  /**
   * `canvas` as it is drawn: during a drag, what is dragged is where it
   * would come to; a new card with nothing written in it yet is on top.
   */
  readonly shown: Canvas;
  /** The file being edited, `canvas` in it; undefined for one that cannot be. */
  readonly editing: CanvasEditing | undefined;
  readonly allowed: Allowed;
  /** The text card being written in; it stays drawn, and shows its content at any zoom. */
  readonly writing: Writing | undefined;
  /** The edge or the group whose text is being written. */
  readonly labelling: Labelling | undefined;
  /** What letting go now would come to, during a drag that does something to the canvas. */
  readonly preview: DragPreview | undefined;
  /** The border a mouse rests on that resizes what is selected. */
  readonly grip: Grip | undefined;
  /** What a mouse rests on, where the canvas is edited. */
  readonly pointed: Pointed | undefined;
  readonly size: Size;
  readonly view: View;
  /** How much the cards show at this zoom. */
  readonly detail: DetailLevel;
  /** The card whose block a mouse rests on, and where, to say its name there. */
  readonly hovered: { readonly card: string; readonly at: Point } | undefined;
  /** The ids of the selected cards, groups and edges. */
  readonly selected: readonly string[];
  readonly gesture: Gesture;
  /** The way the view is on, by a button or a key: each tick takes it further. */
  readonly flight: { readonly from: View; readonly to: View; readonly started: number } | undefined;
  /** The last click, on a card, a group or an edge or on empty canvas at the screen point `at`, which another one soon after makes a double click. */
  readonly click:
    | { readonly card: string | undefined; readonly at: Point; readonly time: number }
    | undefined;
  /** Of the last event only. */
  readonly asks: Asks | undefined;
};

/** How far a pointer goes, in pixels, before a press is a drag. */
export const DRAG_DISTANCE = 4;

/** How soon after a click another makes a double click, in milliseconds. */
const DOUBLE_CLICK_MS = 500;

/** How far apart two clicks on empty canvas may be to be a double click, in pixels. */
const DOUBLE_CLICK_DISTANCE = 8;

/** How long the view takes to where a button or a key sends it. */
const FLIGHT_MS = 350;

/** How large a card gone to is shown, when the zoom there was shows no content or may not. */
const READING_ZOOM = 0.6;

/** How far an arrow key moves the canvas, in pixels. */
const ARROW_STEP = 80;

/** How far an arrow key moves what is selected, in canvas pixels, and with Shift. */
export const NUDGE = 20;
export const NUDGE_FAR = 100;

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

/**
 * `canvas` opened in a pane of `size`, at `place`, or showing all of it; with
 * `document`, the file it is of, to be edited once that is allowed.
 */
export const openCanvas = (
  canvas: Canvas,
  size: Size,
  place?: View,
  document?: CanvasDocument,
): CanvasState => {
  const view = place ?? fitOf(canvas, size);
  return {
    canvas,
    shown: canvas,
    editing: document === undefined ? undefined : startEditing(document),
    allowed: "none",
    writing: undefined,
    labelling: undefined,
    preview: undefined,
    grip: undefined,
    pointed: undefined,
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

/** Whether a gesture is a drag that does something to the canvas. */
export const isDragging = (gesture: Gesture): gesture is Dragging =>
  gesture.kind === "moving" ||
  gesture.kind === "resizing" ||
  gesture.kind === "selecting" ||
  gesture.kind === "adding" ||
  gesture.kind === "connecting" ||
  gesture.kind === "reconnecting";

/** How far the pointer is on the screen from what was pressed, wherever the view has gone since: a list beside it stays. */
const draggedBy = ({ view }: CanvasState, { start, drag }: DragPress, at: Point): number =>
  distance(drag.kind === "adding" ? drag.from : toScreen(view, start), at);

/** The press of a drag, or the drag, with the pointer at `at`: a drag once it went far enough. */
const dragTo = (
  state: CanvasState,
  gesture: Dragging | Extract<Gesture, { kind: "pressed" }>,
  press: DragPress,
  at: Point,
): CanvasState => {
  if (gesture.kind === "pressed" && draggedBy(state, press, at) <= DRAG_DISTANCE) {
    return { ...state, gesture: { ...gesture, at } };
  }
  return {
    ...state,
    selected: selectedBy(state.canvas, press, toCanvas(state.view, at)),
    gesture: { kind: press.drag.kind, pointer: gesture.pointer, at, press },
  };
};

/** The view moved to `view` at once, not by the pointer: what the pointer holds is then what is under it. */
const withView = (state: CanvasState, view: View): CanvasState => {
  const { gesture } = state;
  const moved = { ...state, view, flight: undefined };
  switch (gesture.kind) {
    case "idle":
      return moved;
    case "moving":
    case "resizing":
    case "selecting":
    case "adding":
    case "connecting":
    case "reconnecting":
      return dragTo(moved, gesture, gesture.press, gesture.at);
    case "pressed":
      // A drag holds the point it began at; the view moving far enough under the pointer makes it one.
      if (gesture.press !== undefined) return dragTo(moved, gesture, gesture.press, gesture.at);
      return { ...moved, gesture: { ...gesture, ...regrabbed(view, gesture) } };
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

export const isOnlySelected = ({ selected }: CanvasState, id: string): boolean =>
  selected.length === 1 && selected[0] === id;

/** Whether the text card `id` is being written in. */
export const isWrittenIn = ({ writing }: CanvasState, id: string): boolean =>
  writing?.card.id === id;

/** Whether something is being written, in a card or as a label: most of what is done meanwhile would end that. */
export const isWriting = ({ writing, labelling }: CanvasState): boolean =>
  writing !== undefined || labelling !== undefined;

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
  state.flight === undefined &&
  (state.gesture.kind === "idle" || state.gesture.kind === "pressed");

/**
 * What a press or a mouse at the screen point `at` is on, from what lies on
 * top: a text the screen says is there, a card, the line of an edge, or the
 * border of a group. What is inside a group is empty canvas.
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
    const scrolls = event.touch ? scrolledIn(state, event.scrollable?.card) : undefined;
    return {
      ...state,
      flight: undefined,
      gesture: {
        ...finger,
        kind: "pressed",
        card,
        scrolls: scrolls === undefined ? undefined : event.scrollable,
        press: drag && {
          drag,
          start: finger.held,
          before: state.selected,
          card,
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
      scrolls: undefined,
      press: {
        drag: { kind: "adding", ids: [card.id], card, from: at },
        start,
        before: state.selected,
        card: undefined,
        adding: false,
      },
    },
  };
};

/** The new card `id` is to be as large as `size`: about the same middle when it was just added, in that same step. */
const sizedTo = (
  state: CanvasState,
  { card: id, size }: Extract<CanvasEvent, { type: "sized" }>,
): CanvasState => {
  const { gesture, editing } = state;
  if ((gesture.kind === "pressed" || isDragging(gesture)) && gesture.press !== undefined) {
    const { press } = gesture;
    if (press.drag.kind === "adding" && press.drag.card.id === id) {
      const card = { ...press.drag.card, rect: { ...press.drag.card.rect, ...size } };
      return {
        ...state,
        gesture: { ...gesture, press: { ...press, drag: { ...press.drag, card } } },
      };
    }
  }
  const node = nodeById(state.canvas, id);
  // Something was done since: it is as it is.
  if (node === undefined || editing?.going?.of !== addingStep(id)) return state;
  const rect = rectAround(centerOf(node.rect), size);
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

/** What opening `id` asks for: a card is opened, the text of an edge or a group written. */
const opening = (state: CanvasState, id: string): Asks | undefined => {
  if (cardById(state.canvas, id) !== undefined) return { open: id };
  return canAdd(state) && labelOf(state.canvas, id) !== undefined ? { label: id } : undefined;
};

const clicked = (
  state: CanvasState,
  card: string | undefined,
  { at, time }: { readonly at: Point; readonly time: number },
  { adding = false, box }: { readonly adding?: boolean; readonly box?: Box | undefined } = {},
): CanvasState => {
  if (box !== undefined) return { ...state, click: undefined, asks: { tick: box } };
  if (adding) return toggled(state, card);
  const last = state.click;
  const twice = last !== undefined && last.card === card && time - last.time <= DOUBLE_CLICK_MS;
  if (card === undefined) {
    const adds =
      twice && distance(last.at, at) <= DOUBLE_CLICK_DISTANCE && canAdd({ ...state, selected: [] });
    return {
      ...state,
      selected: [],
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

/** `edits` made as one step; `state` as it was when they do not fit the canvas, or nothing is to be edited. */
const withEdits = (
  state: CanvasState,
  edits: readonly CanvasEdit[],
  repeated?: Repeated,
): CanvasState => {
  if (state.editing === undefined || state.allowed === "none") return state;
  const done = edited(state.editing, edits, repeated);
  return done._tag === "Ok" ? withEditing(state, done.value) : state;
};

/** `editing` is what the canvas is now; what is gone from it is selected no more. */
const withEditing = (state: CanvasState, editing: CanvasEditing): CanvasState => {
  if (editing === state.editing) return state;
  const { canvas } = editing.document;
  return {
    ...state,
    canvas,
    editing,
    selected: stillSelected(state, canvas),
  };
};

/** What of the selected is on `canvas`, or is the card being written in, which may not be on it yet. */
const stillSelected = (state: CanvasState, canvas: Canvas): readonly string[] =>
  state.selected.filter((id) => isOnCanvas(canvas, id) || isWrittenIn(state, id));

/** Whether something may be added to the canvas. */
export const canAdd = ({ allowed, editing }: CanvasState): boolean =>
  allowed === "all" && editing !== undefined;

/** Whether the text of a card may be changed: also over the size limit, to cut it down. */
export const canWrite = ({ allowed, editing }: CanvasState): boolean =>
  allowed !== "none" && editing !== undefined;

/** `card` is the one written in from here on, selected; from far out the view goes to where it can be read. */
const writingIn = (
  before: CanvasState,
  card: TextCard,
  isNew: boolean,
  time: number,
): CanvasState => {
  const state: CanvasState = {
    ...cancelled(finished(before)),
    selected: [card.id],
    writing: { card, isNew, text: card.text },
    editing: before.editing && stepEnded(before.editing),
  };
  return state.detail === "content"
    ? state
    : onWay(state, (from) => viewOf(card, state.size, from), time);
};

const writes = (state: CanvasState, id: string, time: number): CanvasState => {
  const card = cardById(state.canvas, id);
  if (card?.kind !== "text" || !canWrite(state)) return state;
  return writingIn(state, card, false, time);
};

const addsText = (state: CanvasState, card: TextCard, time: number): CanvasState => {
  if (!canAdd(state) || nodeById(state.canvas, card.id) !== undefined) return state;
  const writing = writingIn(state, card, true, time);
  return writing.flight === undefined
    ? withView(writing, revealing(state.view, state.size, card.rect, REVEAL_MARGIN))
    : writing;
};

/** What was written, known as `step`, is taken back, as it is now what it was before: nothing is left to undo. Undefined when it cannot be. */
const unwritten = (state: CanvasState, step: string): CanvasState | undefined => {
  const back = state.editing && takenBack(state.editing, step);
  return back && withEditing(state, back);
};

const isBlank = (text: string): boolean => text.trim() === "";

/** The card being written in has `text`: a new one is on the canvas while it has any. */
const typed = (before: CanvasState, text: string): CanvasState => {
  const { writing } = before;
  if (writing === undefined || writing.text === text) return before;
  const state = { ...before, writing: { ...writing, text } };
  const { card, isNew } = writing;
  const isThere = nodeById(state.canvas, card.id) !== undefined;
  if (isNew && isBlank(text)) {
    if (!isThere) return state;
    // Changed elsewhere meanwhile, there is no taking it back: it is removed, as a step.
    return (
      unwritten(state, writingStep(card)) ?? withEdits(state, [{ type: "removeNode", id: card.id }])
    );
  }
  const edit: CanvasEdit = isThere
    ? { type: "changeNode", id: card.id, to: { text } }
    : { type: "addNode", node: { ...card, text } };
  // However long it takes, it is one step.
  return withEdits(state, [edit], { of: writingStep(card), time: 0 });
};

/** The text of the edge or the group `id` is written from here on, selected, in sight and large enough to be read. */
const labels = (before: CanvasState, id: string, time: number): CanvasState => {
  if (before.labelling?.id === id || !canAdd(before)) return before;
  const done = cancelled(finished(before));
  const text = labelOf(done.canvas, id);
  if (text === undefined) return before;
  // One just added is named in the step that added it.
  const isNew = before.editing?.going?.of === labellingStep(id);
  const state: CanvasState = {
    ...done,
    selected: [id],
    labelling: { id, isNew, before: text, text },
    editing: isNew ? before.editing : done.editing && stepEnded(done.editing),
  };
  const { canvas, view, size, detail } = state;
  const node = nodeById(canvas, id);
  if (node?.kind === "group") return revealed(state, namePlace(node, detail, view.zoom));
  const middle = middleOfEdge(canvas, id);
  if (middle === undefined) return state;
  return detail === "content"
    ? revealed(state, middle)
    : onWay(state, () => centeredOn(middle, size, READING_ZOOM), time);
};

/** The point in the middle of the edge `id`, where its text goes, as an area. */
const middleOfEdge = (canvas: Canvas, id: string): Rect | undefined => {
  const middle = placedEdges(canvas).get(id)?.path.middle;
  return middle && { ...middle, width: 0, height: 0 };
};

/** The edge or the group whose text is written has `text`. */
const labelled = (state: CanvasState, text: string): CanvasState => {
  const { labelling, canvas } = state;
  if (labelling === undefined || labelling.text === text) return state;
  const next = { ...state, labelling: { ...labelling, text } };
  const { id } = labelling;
  return withEdits(next, [labelEdit(canvas, id, text)], { of: labellingStep(id), time: 0 });
};

/** Nothing more is written, in a card or as a label: what was is one step, or none where it came to nothing. */
const finished = (state: CanvasState): CanvasState => {
  const { writing, labelling } = state;
  if (!isWriting(state)) return state;
  const isAsBefore =
    writing === undefined
      ? labelling?.isNew === false && labelIn(labelling.text) === labelling.before
      : !writing.isNew && writing.text === writing.card.text;
  const step =
    writing === undefined ? labellingStep(labelling?.id ?? "") : writingStep(writing.card);
  const kept = (isAsBefore ? unwritten(state, step) : undefined) ?? state;
  const done = { ...kept, writing: undefined, labelling: undefined };
  return {
    ...done,
    editing: done.editing && stepEnded(done.editing),
    selected: stillSelected(done, done.canvas),
  };
};

/** What is written in once the canvas is `canvas`, by a change made elsewhere; `goesOn`, when nothing of the card changed. */
const writingAfter = (
  { writing, canvas: before }: CanvasState,
  canvas: Canvas,
): { readonly writing: Writing | undefined; readonly goesOn: boolean } => {
  if (writing === undefined) return { writing, goesOn: false };
  const { id } = writing.card;
  const now = cardById(canvas, id);
  if (now === undefined && nodeById(before, id) === undefined) return { writing, goesOn: true };
  if (now?.kind !== "text") return { writing: undefined, goesOn: false };
  if (now.text !== writing.text) {
    return { writing: { card: now, isNew: false, text: now.text }, goesOn: false };
  }
  // Where it is now, should it be emptied and written in again.
  const { text } = writing.card;
  return { writing: { ...writing, card: { ...now, text } }, goesOn: true };
};

/** The edge or the group whose text is written once the canvas is `canvas`, by a change made elsewhere; `goesOn`, when nothing of the text changed. */
const labellingAfter = (
  { labelling }: CanvasState,
  canvas: Canvas,
): { readonly labelling: Labelling | undefined; readonly goesOn: boolean } => {
  const now = labelling && labelOf(canvas, labelling.id);
  if (labelling === undefined || now === undefined) return { labelling: undefined, goesOn: false };
  return now === labelIn(labelling.text)
    ? { labelling, goesOn: true }
    : { labelling: { ...labelling, isNew: false, before: now, text: now }, goesOn: false };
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
      return clicked({ ...last, gesture: IDLE }, press?.card ?? gesture.card, event, press);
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

/**
 * The gesture is over without being done: what is selected is what it was
 * before. The view stays where it got to: it is no change to the canvas.
 */
const cancelled = (state: CanvasState): CanvasState => {
  const { gesture, canvas } = state;
  return {
    ...state,
    gesture: IDLE,
    click: undefined,
    selected: isDragging(gesture)
      ? gesture.press.before.filter((id) => isOnCanvas(canvas, id))
      : state.selected,
  };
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

const revealed = (state: CanvasState, rect: Rect | undefined): CanvasState => {
  // It is in sight, or comes there by itself.
  if (rect === undefined || showsAll(state.flight?.to ?? state.view, state.size, rect)) {
    return state;
  }
  return withView(state, revealing(state.view, state.size, rect, REVEAL_MARGIN));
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
  const on =
    handle !== undefined
      ? "dot"
      : thing === undefined || cardById(canvas, thing) !== undefined
        ? undefined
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
    const shown = draft === undefined ? canvas : { ...canvas, nodes: [...canvas.nodes, draft] };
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

/** The state `event` brings `state` to. */
export const stepCanvas = (before: CanvasState, event: CanvasEvent): CanvasState => {
  const next = handled(before, event);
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
    case "edit": {
      const next = withEdits(finished(state), event.edits, event.repeated);
      return event.select === undefined || next === state
        ? next
        : { ...next, selected: event.select };
    }
    case "write":
      return writes(state, event.card, event.time);
    case "addText":
      return addsText(state, event.card, event.time);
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
        : withEditing(state, filesMovedIn(state.editing, event.movedTo, isWriting(state)));
    case "filesGone":
      return state.editing === undefined
        ? state
        : withEditing(state, filesGoneFrom(state.editing, event.isGone));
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
