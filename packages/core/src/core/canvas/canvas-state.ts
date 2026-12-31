/**
 * The state of an open canvas (白板), what happens to it, and the few steps
 * all else is made of: another view, other contents, a gesture called off.
 * What the events do is in `gestures.ts`, and in `writing-steps.ts`.
 *
 * Points are screen points, counted from the canvas pane's top left corner.
 */
import { unreachable } from "../../lib/result/index.ts";
import type { CanvasDocument, CanvasEdit, CanvasMove, MovedTo } from "./canvas-document.ts";
import {
  type Canvas,
  type CanvasNode,
  type Edge,
  type FileCard,
  isCard,
  type TextCard,
} from "./canvas-file.ts";
import { detailAt, type DetailLevel } from "./detail.ts";
import {
  type Box,
  type DragKind,
  type DragPress,
  type DragPreview,
  type Grip,
  type Inside,
  selectedBy,
} from "./drags.ts";
import { type CanvasEditing, edited, type Repeated, startEditing } from "./editing.ts";
import type { Extending } from "./extending.ts";
import { boundsOf, distance, type Point, type Rect, type Size } from "./geometry.ts";
import type { Labelling } from "./labelling.ts";
import { isOnCanvas } from "./on-canvas.ts";
import {
  centeredOn,
  fittingZoom,
  fitView,
  revealing,
  showsAll,
  toCanvas,
  toScreen,
  type View,
} from "./viewport.ts";
import type { Writing } from "./writing.ts";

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
  /**
   * What another view of the same canvas came to, in another pane (窗格): its
   * contents and the steps to undo are one with it. The view, what is
   * selected and what goes on here stay this one's own.
   */
  | {
      readonly type: "shared";
      readonly canvas: Canvas;
      readonly editing: CanvasEditing | undefined;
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
  /** With `edge`, the one drawn to where the card is (`extending`): both are on the canvas as soon as something is written. */
  | {
      readonly type: "addText";
      readonly card: TextCard;
      readonly edge?: Edge;
      readonly time: number;
    }
  /** The edge let go on empty canvas would go to a card of this kind; `settled`, that is the one chosen. */
  | { readonly type: "extend"; readonly adds: Extending["adds"]; readonly settled: boolean }
  /** It goes nowhere: nothing was chosen. */
  | { readonly type: "extendNot" }
  /** The card being written in has this text now. */
  | { readonly type: "typed"; readonly text: string }
  /** The text of the edge, or the name of the group, `id` is to be written: at `time`. */
  | { readonly type: "label"; readonly id: string; readonly time: number }
  /** It is this now. */
  | { readonly type: "labelled"; readonly text: string }
  /** No more is written in it. Any press on the canvas says so too: one in the card itself is its editor's. */
  | { readonly type: "finish" }
  /** Files of the vault moved: the canvas names them where they are now; with `stepsOnly`, it does already, and only what is undone is to. */
  | { readonly type: "filesMoved"; readonly move: CanvasMove; readonly stepsOnly?: boolean }
  /**
   * Files of the vault moved: a card on its way here from beside the canvas
   * is the one of its file where that is now. Apart from `filesMoved`, as the
   * views of a canvas have its contents together, but each its own drag.
   */
  | { readonly type: "carriedMoved"; readonly movedTo: MovedTo }
  /** Files are gone from where they were, nobody knows where to: no step puts one back on the canvas, nor does a drag add one. */
  | { readonly type: "filesGone"; readonly isGone: (file: string) => boolean }
  /** What was done can no longer be undone. */
  | { readonly type: "forgetSteps" }
  | { readonly type: "allow"; readonly allowed: Allowed }
  /** These are selected: the one a menu was opened on. */
  | { readonly type: "select"; readonly ids: readonly string[] };

type Scrollable = { readonly card: string; readonly top: number };

export type Finger = {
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
      /** Where it is on nothing, the group it is inside of. */
      readonly inside: Inside | undefined;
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
  /** What a press there takes hold of; `inside`, a drag moves the selected group (群組) it is in. */
  readonly on: "dot" | "edge" | "group" | "inside" | undefined;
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
  /** The edge let go on empty canvas, while it is asked what card it goes to. */
  readonly extending: Extending | undefined;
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

/** How large a card gone to is shown, when the zoom there was shows no content or may not. */
export const READING_ZOOM = 0.6;

/** The room left around a card or a group brought onto the screen. */
export const REVEAL_MARGIN = 24;

export const IDLE: Gesture = { kind: "idle" };

export const fitOf = (canvas: Canvas, size: Size): View =>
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
    extending: undefined,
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
export const regrabbed = (view: View, { pointer, at }: Finger): Finger => ({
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
export const draggedBy = ({ view }: CanvasState, { start, drag }: DragPress, at: Point): number =>
  distance(drag.kind === "adding" ? drag.from : toScreen(view, start), at);

/** The press of a drag, or the drag, with the pointer at `at`: a drag once it went far enough. */
export const dragTo = (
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
export const withView = (state: CanvasState, view: View): CanvasState => {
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

/** The card a press or a drag from beside the canvas would add; undefined while there is none. */
export const carriedCard = ({ gesture }: CanvasState): FileCard | undefined => {
  const drag = "press" in gesture ? gesture.press?.drag : undefined;
  return drag?.kind === "adding" ? drag.card : undefined;
};

/** That card is `card` from now on. */
export const withCarried = (state: CanvasState, card: FileCard): CanvasState => {
  const { gesture } = state;
  if (gesture.kind !== "pressed" && !isDragging(gesture)) return state;
  if (gesture.press?.drag.kind !== "adding") return state;
  const press = { ...gesture.press, drag: { ...gesture.press.drag, card } };
  return { ...state, gesture: { ...gesture, press } };
};

/** Whether the text card `id` is being written in. */
export const isWrittenIn = ({ writing }: CanvasState, id: string): boolean =>
  writing?.card.id === id;

/** Whether something is being written, in a card or as a label: most of what is done meanwhile would end that. */
export const isWriting = ({ writing, labelling }: CanvasState): boolean =>
  writing !== undefined || labelling !== undefined;

/** `edits` made as one step; `state` as it was when they do not fit the canvas, or nothing is to be edited. */
export const withEdits = (
  state: CanvasState,
  edits: readonly CanvasEdit[],
  repeated?: Repeated,
): CanvasState => {
  if (state.editing === undefined || state.allowed === "none") return state;
  const done = edited(state.editing, edits, repeated);
  return done._tag === "Ok" ? withEditing(state, done.value) : state;
};

/** `editing` is what the canvas is now; what is gone from it is selected no more. */
export const withEditing = (state: CanvasState, editing: CanvasEditing): CanvasState => {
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
export const stillSelected = (state: CanvasState, canvas: Canvas): readonly string[] =>
  state.selected.filter((id) => isOnCanvas(canvas, id) || isWrittenIn(state, id));

/** Whether something may be added to the canvas. */
export const canAdd = ({ allowed, editing }: CanvasState): boolean =>
  allowed === "all" && editing !== undefined;

/** Whether the text of a card may be changed: also over the size limit, to cut it down. */
export const canWrite = ({ allowed, editing }: CanvasState): boolean =>
  allowed !== "none" && editing !== undefined;

/**
 * The gesture is over without being done: what is selected is what it was
 * before. The view stays where it got to: it is no change to the canvas.
 */
export const cancelled = (state: CanvasState): CanvasState => {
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

/** On its way to `to`; pressed again on the way, a zoom goes on from where the last one was going. */
export const onWay = (state: CanvasState, to: (from: View) => View, time: number): CanvasState => ({
  ...cancelled(state),
  flight: { from: state.view, to: to(state.flight?.to ?? state.view), started: time },
});

/** Where to look at `node` from: all of a group; a card at the zoom there is if that shows content, as far out as it takes to see it whole. */
export const viewOf = (node: CanvasNode, size: Size, { zoom }: View): View => {
  if (!isCard(node)) return fitView(node.rect, size);
  const reading = detailAt(zoom, "names") === "content" ? zoom : READING_ZOOM;
  return centeredOn(node.rect, size, Math.min(reading, fittingZoom(node.rect, size)));
};

export const revealed = (state: CanvasState, rect: Rect | undefined): CanvasState => {
  // It is in sight, or comes there by itself.
  if (rect === undefined || showsAll(state.flight?.to ?? state.view, state.size, rect)) {
    return state;
  }
  return withView(state, revealing(state.view, state.size, rect, REVEAL_MARGIN));
};
