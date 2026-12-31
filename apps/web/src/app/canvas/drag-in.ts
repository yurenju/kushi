/**
 * Dragging a file onto an open canvas (白板), from the sidebar or by its name
 * in another pane (窗格; file-drag.ts). The drag itself is the state
 * machine's (`take` in gestures.ts).
 */
import { useEffect, useEffectEvent } from "react";
import { carriedCard, type FileCard, type Point } from "@kushi/core/core/canvas/index.ts";
import { addFileTarget, type Taken } from "../shell/file-drag.ts";
import { isPressed } from "../shell/pointer-press.ts";
import { type ClientPoint, heldIn } from "./canvas-input.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";

/** `card` follows `press` onto the canvas of `store`. */
const takeCard = (
  store: CanvasStore,
  press: PointerEvent,
  card: FileCard,
  handlers: {
    readonly pointAt: (event: ClientPoint) => Point;
    readonly onPress: () => void;
    readonly onDrag: () => void;
    readonly onAdded: () => void;
  },
): Taken => {
  const { pointAt, onPress, onDrag, onAdded } = handlers;
  const { pointerId: pointer } = press;
  const told = (event: PointerEvent) => ({
    pointer,
    at: pointAt(event),
    time: event.timeStamp,
    held: heldIn(event),
  });
  onPress();
  store.send({ type: "take", pointer, at: pointAt(press), card });
  return {
    state: () => {
      const { kind } = store.state().gesture;
      return kind === "idle" ? "over" : kind === "adding" ? "dragging" : "pressed";
    },
    path: () => carriedCard(store.state())?.file,
    onDrag,
    move: (event) => {
      store.send({ type: "move", pressed: isPressed(event), ...told(event) });
    },
    letGo: (event) => {
      const done = store.send({ type: "up", ...told(event) });
      if (done.selected.includes(card.id)) onAdded();
      return done.asks !== undefined && "letClick" in done.asks;
    },
    cancel: () => {
      store.send({ type: "cancel", pointer });
    },
    subscribe: store.subscribe,
  };
};

export const useDragIn = (options: {
  readonly store: CanvasStore;
  /** The canvas on screen; null until it is. */
  readonly element: HTMLElement | null;
  /** Whether something may be added; the sidebar and the names are left alone while it is not. */
  readonly enabled: boolean;
  readonly pointAt: (event: ClientPoint) => Point;
  /** A new card of the file at `path`; undefined when that is none, or not one to add. */
  readonly cardFor: (path: string) => FileCard | undefined;
  /** Something was pressed which a drag onto this canvas may come of, or comes onto it now. */
  readonly onPress: () => void;
  /** `card` is being dragged. */
  readonly onDrag: (card: FileCard) => void;
  /** The card `id` was added. */
  readonly onAdded: (id: string) => void;
}): void => {
  const { store, element, enabled } = options;
  const cardFor = useEffectEvent(options.cardFor);
  const pointAt = useEffectEvent(options.pointAt);
  const onPress = useEffectEvent(options.onPress);
  const onDrag = useEffectEvent(options.onDrag);
  const onAdded = useEffectEvent(options.onAdded);

  useEffect(() => {
    if (!enabled || element === null) return undefined;
    return addFileTarget({
      element,
      aim: (path) => {
        const card = cardFor(path);
        return (
          card &&
          ((press) =>
            takeCard(store, press, card, {
              pointAt: (event) => pointAt(event),
              onPress: () => onPress(),
              onDrag: () => onDrag(card),
              onAdded: () => onAdded(card.id),
            }))
        );
      },
    });
  }, [store, element, enabled]);
};
