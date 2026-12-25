/**
 * Dragging a file onto an open canvas (白板) from the sidebar: the note list
 * (最近修改) or the file tree. The drag itself is the state machine's
 * (`take` in gestures.ts); here is only what the browser needs for it while
 * the pointer is off the canvas.
 *
 * It listens on the page, and captures the pointer only once it is a drag:
 * before, that would take the click from the row pressed, and a press that
 * is no drag is to open the note as ever, with whatever key is held.
 */
import { useEffect, useEffectEvent } from "react";
import type { FileCard, Point } from "@kushi/core/core/canvas/index.ts";
import { type ClientPoint, heldIn, isLetGo, isPressed, startsGesture } from "./canvas-input.ts";
import type { CanvasStore } from "./canvas-store.ts";

/** The path of the row of the sidebar `target` is in, as the lists write it; a folder's too. */
const pathOfRow = (target: EventTarget | null): string | undefined => {
  if (!(target instanceof Element) || target.closest(".sidebar") === null) return undefined;
  const row = target.closest<HTMLElement>("[data-note-path], [data-entry-path]");
  return row?.dataset["notePath"] ?? row?.dataset["entryPath"];
};

/**
 * Keeps the browser's click at the end of the press going on from doing
 * anything, whatever becomes of the canvas until then. A click by a key, or
 * a script, is another.
 */
const withoutClick = (): void => {
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  const swallow = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    over.abort();
  };
  window.addEventListener("click", swallow, options);
  // With the next press, that one had none.
  window.addEventListener("pointerdown", () => over.abort(), options);
};

export const useDragIn = (options: {
  readonly store: CanvasStore;
  /** Whether something may be added; the sidebar is left alone while it is not. */
  readonly enabled: boolean;
  readonly pointAt: (event: ClientPoint) => Point;
  /** A new card of the file at `path`; undefined when that is none, or not one to add. */
  readonly cardFor: (path: string) => FileCard | undefined;
  /** A row was pressed, which a drag may come of. */
  readonly onPress: () => void;
  /** `card` is being dragged. */
  readonly onDrag: (card: FileCard) => void;
  /** The card `id` was added. */
  readonly onAdded: (id: string) => void;
}): void => {
  const { store, enabled } = options;
  const cardOfRow = useEffectEvent((target: EventTarget | null) => {
    const path = pathOfRow(target);
    return path === undefined ? undefined : options.cardFor(path);
  });
  const pointAt = useEffectEvent(options.pointAt);
  const onPress = useEffectEvent(options.onPress);
  const onDrag = useEffectEvent(options.onDrag);
  const onAdded = useEffectEvent(options.onAdded);

  useEffect(() => {
    if (!enabled) return undefined;
    /** Ends what follows the press going on. */
    let stop: (() => void) | undefined;

    const follow = (press: PointerEvent, card: FileCard) => {
      const { pointerId: pointer } = press;
      const over = new AbortController();
      const listening = { capture: true, signal: over.signal };
      /** Whether it was a drag, wherever it came to since: then it is no click. */
      let dragged = false;
      const isNoClick = () => {
        if (!dragged) withoutClick();
        dragged = true;
      };
      stop = () => {
        stop = undefined;
        over.abort();
        delete document.documentElement.dataset["carrying"];
        store.send({ type: "cancel", pointer });
      };
      /** What an event of the pointer came to; the canvas under it is not told of it once more. */
      const became = (state: ReturnType<CanvasStore["state"]>, event: Event) => {
        const isDrag = state.gesture.kind === "adding";
        if (isDrag && !dragged) {
          isNoClick();
          document.documentElement.dataset["carrying"] = "true";
          // From here on there is no click to lose, and outside the window it is told of too.
          document.documentElement.setPointerCapture(pointer);
          onDrag(card);
        }
        if (dragged) event.stopPropagation();
        if (state.gesture.kind === "idle") stop?.();
      };
      const told = (event: PointerEvent) => ({
        pointer,
        at: pointAt(event),
        time: event.timeStamp,
        held: heldIn(event),
      });
      const letGo = (event: PointerEvent) => {
        if (store.state().gesture.kind === "idle") {
          // Called off by something else, as the window losing the focus.
          stop?.();
          return;
        }
        const done = store.send({ type: "up", ...told(event) });
        const { asks } = done;
        // Let go far away with no move told of before, it was a drag all the same.
        if (asks === undefined || !("letClick" in asks)) isNoClick();
        became(done, event);
        if (done.selected.includes(card.id)) onAdded(card.id);
      };
      window.addEventListener(
        "pointermove",
        (event) => {
          if (event.pointerId !== pointer) return;
          if (isLetGo(event)) {
            letGo(event);
            return;
          }
          became(store.send({ type: "move", pressed: isPressed(event), ...told(event) }), event);
        },
        listening,
      );
      window.addEventListener(
        "pointerup",
        (event) => {
          if (event.pointerId === pointer && event.button === 0) letGo(event);
        },
        listening,
      );
      window.addEventListener(
        "contextmenu",
        (event) => {
          // Another button in the middle of a drag: that goes on.
          if (!dragged) return;
          event.preventDefault();
          event.stopPropagation();
        },
        listening,
      );
      for (const type of ["pointercancel", "lostpointercapture"] as const) {
        window.addEventListener(
          type,
          (event) => {
            if (event.pointerId !== pointer) return;
            // Chromium takes it away when another button comes up in the middle of the drag.
            if (type === "lostpointercapture" && isPressed(event)) {
              document.documentElement.setPointerCapture(pointer);
            } else {
              stop?.();
            }
          },
          listening,
        );
      }
      window.addEventListener(
        "keydown",
        (event) => {
          // The focus is on the row, not on the canvas. Whatever is held: it calls it off.
          if (event.key !== "Escape" || store.state().gesture.kind !== "adding") return;
          event.preventDefault();
          event.stopPropagation();
          stop?.();
        },
        listening,
      );
      store.send({ type: "take", pointer, at: pointAt(press), card });
    };

    const listening = new AbortController();
    const { signal } = listening;
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (event.pointerType === "touch" || !startsGesture(event)) return;
        const card = cardOfRow(event.target);
        if (card === undefined) return;
        stop?.();
        onPress();
        follow(event, card);
      },
      { signal },
    );
    // The browser would take the pointer away for a drag of its own: a row is a link.
    document.addEventListener(
      "dragstart",
      (event) => {
        if (pathOfRow(event.target) !== undefined) event.preventDefault();
      },
      { signal },
    );
    return () => {
      listening.abort();
      stop?.();
    };
  }, [store, enabled]);
};
