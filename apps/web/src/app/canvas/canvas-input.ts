/** What the browser says of the pointer, the wheel and the keys over a canvas (白板), as the state machine is told of it. */
import { type KeyboardEvent, type PointerEvent, useEffect, useEffectEvent } from "react";
import type {
  Box,
  CanvasKey,
  EditingKey,
  HeldKeys,
  Point,
  ResizingKey,
} from "@kushi/core/core/canvas/index.ts";
import { type CommandName, holdsCommandKey } from "@kushi/core/core/keyboard/index.ts";
import { boxLineAt, isCommandShiftOnly, isShortcut, platform } from "../../editor/view/index.ts";
import type { CanvasStore } from "./canvas-store.ts";

/** The keys that move, choose and scroll, by `KeyboardEvent.key`; the zooming ones are registered shortcuts. */
const KEYS: Readonly<Partial<Record<string, CanvasKey>>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  PageUp: "pageUp",
  PageDown: "pageDown",
  Home: "start",
  End: "end",
  Escape: "escape",
  Enter: "open",
  " ": "select",
};

const ARROWS: ReadonlySet<CanvasKey> = new Set(["up", "down", "left", "right"]);

/** What the arrows do with the command key and Shift held: they move the right side, or the bottom. */
const RESIZING: Readonly<Partial<Record<string, ResizingKey>>> = {
  ArrowRight: "wider",
  ArrowLeft: "narrower",
  ArrowDown: "taller",
  ArrowUp: "shorter",
};

const ZOOM_COMMANDS = [
  ["zoomOut", "zoomOut"],
  ["zoomIn", "zoomIn"],
  ["zoomToFit", "fit"],
] as const satisfies readonly (readonly [CommandName, CanvasKey])[];

export type Modified = {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

export const heldIn = (event: Modified): HeldKeys => ({
  command: holdsCommandKey(event, platform()),
  shift: event.shiftKey,
  alt: event.altKey,
});

/** The key `event` is on the canvas; `gesturing`, while a gesture goes on. */
export const keyOf = (event: KeyboardEvent, gesturing: boolean): CanvasKey | undefined => {
  // It calls off a gesture whatever is held: Shift is, all through selecting an area.
  if (gesturing && event.key === "Escape") return "escape";
  for (const [command, key] of ZOOM_COMMANDS) {
    if (isShortcut(command, event.nativeEvent)) return key;
  }
  if (isCommandShiftOnly(event)) return RESIZING[event.key];
  if (event.metaKey || event.ctrlKey || event.altKey) return undefined;
  const key = KEYS[event.key];
  // Shift adds to what is selected, as with a click.
  if (event.shiftKey && key === "open") return "toggle";
  // With Shift an arrow moves what is selected further.
  return event.shiftKey && (key === undefined || !ARROWS.has(key)) ? undefined : key;
};

/**
 * Whether a press starts a gesture: the main button's. On a Mac Ctrl and a
 * click open a menu, which may keep the release to itself.
 */
export const startsGesture = (event: Modified & { readonly button: number }): boolean =>
  event.button === 0 && !(event.ctrlKey && platform() === "apple");

/** Whether the main button, or the finger, is down in `buttons` (`PointerEvent.buttons`). */
export const isPressed = ({ buttons }: { readonly buttons: number }): boolean => buttons % 2 === 1;

/** Whether a move of the pointer says the main button was let go: so it does while another one stays down. */
export const isLetGo = (event: { readonly button: number; readonly buttons: number }): boolean =>
  event.button === 0 && event.buttons !== 0 && !isPressed(event);

/** Whether a press is on the scrollbar of a card's content, which is the browser's to follow. */
export const onScrollbar = ({ target, nativeEvent }: PointerEvent): boolean =>
  target instanceof HTMLElement &&
  target.matches(".canvas-card-body") &&
  nativeEvent.offsetX >= target.clientWidth;

const EDITING_COMMANDS = [
  ["undo", "undo"],
  ["redo", "redo"],
  ["selectAll", "selectAll"],
  ["removeFromCanvas", "remove"],
] as const satisfies readonly (readonly [CommandName, EditingKey])[];

/** What has keys of its own: what is typed in, menus, popovers and dialogs. */
const KEEPS_KEYS =
  'input, textarea, select, dialog, [popover], [role="menu"], [contenteditable]:not([contenteditable="false"])';

/**
 * Whether what is done at `target` is for the canvas on `page`: on it, or,
 * in the pane in use (正在用的窗格), on the rest of that pane, as a button of
 * its top bar with its menu closed, or while nothing has the focus.
 */
export const isForCanvas = (target: EventTarget | null, page: Element | null): boolean => {
  if (!(target instanceof Element) || page === null) return false;
  if (target.closest(KEEPS_KEYS) !== null) return false;
  if (page.contains(target)) return true;
  const pane = page.closest(".pane");
  if (pane?.getAttribute("data-used") === "false") return false;
  if (target === document.body || target === pane) return true;
  // With a menu open, the button that opened it may still have the focus.
  return pane?.contains(target) === true && pane.querySelector(":popover-open") === null;
};

/**
 * Calls `onKey` for the shortcuts that edit the canvas on `page`, whatever
 * of it has the focus or while nothing on the whole page has: what is
 * typed in keeps its own. `onKey` returns whether it did anything with it.
 */
export const useEditingKeys = (
  page: Element | null,
  onKey: (key: EditingKey, event: KeyboardEvent["nativeEvent"]) => boolean,
): void => {
  const onKeyDown = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.defaultPrevented || !isForCanvas(event.target, page)) return;
    const found = EDITING_COMMANDS.find(([command]) => isShortcut(command, event));
    if (found !== undefined && onKey(found[1], event)) event.preventDefault();
  });
  useEffect(() => {
    if (page === null) return undefined;
    const listener = (event: globalThis.KeyboardEvent) => onKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [page]);
};

/** The keys that go to the card, the group or the edge with the focus; all others go to a card only. */
export const isForNode = (key: CanvasKey): boolean =>
  key === "select" || key === "toggle" || key === "open";

export const isResizing = (key: CanvasKey): key is ResizingKey =>
  Object.values(RESIZING).some((each) => each === key);

/** The id of the card, the group or the edge `target` is in, or the text of which is written in it. */
export const nodeOf = (target: EventTarget | null): string | undefined => {
  const node =
    target instanceof Element
      ? target.closest<HTMLElement | SVGElement>(
          "[data-card], [data-group], [data-edge], [data-labels]",
        )
      : null;
  const { card, group, edge, labels } = node?.dataset ?? {};
  return card ?? group ?? edge ?? labels;
};

/** The edge whose text, or the group whose name, `target` is. */
export const namedAt = (target: EventTarget | null): string | undefined => {
  const label =
    target instanceof Element
      ? target.closest<HTMLElement>("[data-label-of], [data-name-of]")
      : null;
  return label?.dataset["labelOf"] ?? label?.dataset["nameOf"];
};

/** The id of the card `target` is in, if it is in one. */
export const cardOf = (target: EventTarget | null): string | undefined => {
  const card = target instanceof Element ? target.closest<HTMLElement>("[data-card]") : null;
  return card?.dataset["card"];
};

/** Whether `target` is in the card `id`. */
export const isIn = (target: EventTarget | null, id: string | undefined): boolean =>
  id !== undefined && cardOf(target) === id;

/** Whether `target` is what the text of an edge or the name of a group is written in with. */
export const isInLabelBox = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest("[data-labels]") !== null;

/** Whether `target` is what is written in with. */
export const isInEditor = (target: EventTarget | null): boolean =>
  isInLabelBox(target) ||
  (target instanceof Element && target.closest(".canvas-card-editor") !== null);

/** The box `target` is in a text card, which the styles let be pressed. */
export const boxAt = (target: EventTarget | null): Box | undefined => {
  const line = boxLineAt(target);
  const card = cardOf(target);
  return line === undefined || card === undefined ? undefined : { card, line };
};

/** The card `target` is in when its content is larger than it, and how far that is scrolled. */
export const scrollableAt = (
  target: EventTarget | null,
): { readonly card: string; readonly top: number } | undefined => {
  const body = target instanceof Element ? target.closest(".canvas-card-body") : null;
  const card = cardOf(target);
  return body !== null && card !== undefined && body.scrollHeight > body.clientHeight
    ? { card, top: body.scrollTop }
    : undefined;
};

export type ClientPoint = { readonly clientX: number; readonly clientY: number };

const WHEEL_UNITS = ["pixel", "line", "page"] as const;

/** Listens for the wheel on `pane`, taking it from the page: React's own listener could not. */
export const useWheel = (
  pane: HTMLElement | null,
  store: CanvasStore,
  pointAt: (event: ClientPoint) => Point,
): void => {
  const onWheel = useEffectEvent((event: WheelEvent) => {
    const held = heldIn(event);
    const { asks } = store.send({
      type: "wheel",
      at: pointAt(event),
      dx: event.deltaX,
      dy: event.deltaY,
      unit: WHEEL_UNITS[event.deltaMode] ?? "pixel",
      // A trackpad's pinch comes as a wheel with Ctrl held, on Apple platforms too.
      held: { ...held, command: held.command || event.ctrlKey },
      scrollable: scrollableAt(event.target)?.card,
      time: event.timeStamp,
    });
    const leftToCard = asks !== undefined && "scroll" in asks;
    if (!leftToCard) event.preventDefault();
  });
  useEffect(() => {
    if (pane === null) return undefined;
    const listener = (event: WheelEvent) => onWheel(event);
    pane.addEventListener("wheel", listener, { passive: false });
    return () => pane.removeEventListener("wheel", listener);
  }, [pane]);
};

/** The number `event` has as `name`: Safari's own events are in no type library. */
const numberIn = (event: Event, name: string): number => {
  const value: unknown = Reflect.get(event, name);
  return typeof value === "number" ? value : 0;
};

/**
 * Listens for a trackpad's pinch as desktop Safari tells of it, with events
 * of its own in place of the wheel other browsers send, and keeps the page
 * from zooming.
 */
export const useSafariPinch = (
  pane: HTMLElement | null,
  store: CanvasStore,
  pointAt: (event: ClientPoint) => Point,
): void => {
  const onGesture = useEffectEvent((event: Event) => {
    event.preventDefault();
    const at = pointAt({
      clientX: numberIn(event, "clientX"),
      clientY: numberIn(event, "clientY"),
    });
    if (event.type === "gesturestart") store.send({ type: "zoomStart", at });
    else if (event.type === "gestureend") store.send({ type: "zoomEnd" });
    else store.send({ type: "zoomTo", at, scale: numberIn(event, "scale") });
  });
  useEffect(() => {
    if (pane === null) return undefined;
    const types = ["gesturestart", "gesturechange", "gestureend"];
    const listener = (event: Event) => onGesture(event);
    for (const type of types) pane.addEventListener(type, listener, { passive: false });
    return () => {
      for (const type of types) pane.removeEventListener(type, listener);
    };
  }, [pane]);
};
