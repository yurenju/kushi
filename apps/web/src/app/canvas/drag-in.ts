/**
 * Dragging a file onto an open canvas (白板): from the sidebar, the note list
 * (最近修改) or the file tree, or by its name in another pane (窗格). The drag
 * itself is the state machine's (`take` in gestures.ts); here is only what
 * the browser needs for it while the pointer is off the canvas.
 *
 * It listens on the page, and captures the pointer only once it is a drag:
 * before, that would take the click from what was pressed, and a press that
 * is no drag is to open the note as ever, or edit its name.
 *
 * With several canvases on screen the drag is one: only the state machine of
 * the canvas under the pointer, or of the last it was over, is told of it,
 * so that nothing is drawn in the others.
 */
import { useEffect, useEffectEvent } from "react";
import { carriedCard, contains, type FileCard, type Point } from "@kushi/core/core/canvas/index.ts";
import { type ClientPoint, heldIn, isLetGo, isPressed, startsGesture } from "./canvas-input.ts";
import type { CanvasStore } from "./canvas-store.ts";

/** The path of the file whose name (`dragsFile`) `target` is; undefined while that is being edited: a drag selects in it then. */
const pathOfName = (target: Element): string | undefined => {
  const name = target.closest<HTMLElement>("[data-drags-file]");
  return name?.contains(document.activeElement) === true && name.isContentEditable
    ? undefined
    : name?.dataset["dragsFile"];
};

/** The path of the row of the sidebar `target` is in, as the lists write it; a folder's too. */
const pathOfRow = (target: Element): string | undefined => {
  if (target.closest(".sidebar") === null) return undefined;
  const row = target.closest<HTMLElement>("[data-note-path], [data-entry-path]");
  return row?.dataset["notePath"] ?? row?.dataset["entryPath"];
};

const pathAt = (target: EventTarget | null): string | undefined =>
  target instanceof Element ? (pathOfRow(target) ?? pathOfName(target)) : undefined;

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

/** A canvas on screen that something may be added to. */
type Target = {
  readonly store: CanvasStore;
  readonly element: HTMLElement;
  readonly pointAt: (event: ClientPoint) => Point;
  readonly cardFor: (path: string) => FileCard | undefined;
  readonly onPress: () => void;
  readonly onDrag: (card: FileCard) => void;
  readonly onAdded: (id: string) => void;
};

/** One of them, and the card it would have as the drag came to it: its state machine has that from then on. */
type Aim = { readonly target: Target; readonly card: FileCard };

/** Every one there is, in no order. */
const targets = new Set<Target>();
let listening: AbortController | undefined;
/** The drag going on, or the press one may come of: which canvas has it, and how to end it. */
let going: { readonly aim: () => Aim; readonly stop: () => void } | undefined;

/** A canvas with no size is hidden, as there is no room for its pane; what is told of the pointer says nothing of it then. */
const isShown = ({ element }: Target): boolean => element.clientWidth > 0;

const isInUse = ({ element }: Target): boolean =>
  element.closest('.pane[data-used="true"]') !== null;

const isOver = ({ element }: Target, { clientX, clientY }: ClientPoint): boolean =>
  contains(element.getBoundingClientRect(), { x: clientX, y: clientY });

const aimAt = (target: Target, path: string): Aim | undefined => {
  const card = target.cardFor(path);
  return card && { target, card };
};

/** Whether a dialog lies over the canvases: nothing is let go under it. */
const isUnderDialog = (): boolean => document.querySelector("dialog:modal") !== null;

const follow = (press: PointerEvent, first: Aim) => {
  const { pointerId: pointer } = press;
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  let aim = first;
  /** Whether it was a drag, wherever it came to since: then it is no click. */
  let dragged = false;
  const isNoClick = () => {
    if (!dragged) withoutClick();
    dragged = true;
  };
  let unwatch: (() => void) | undefined;
  const stop = () => {
    going = undefined;
    unwatch?.();
    over.abort();
    delete document.documentElement.dataset["carrying"];
    aim.target.store.send({ type: "cancel", pointer });
  };
  const take = () => {
    const { store, pointAt, onPress } = aim.target;
    onPress();
    unwatch?.();
    store.send({ type: "take", pointer, at: pointAt(press), card: aim.card });
    // Called off by something else, as its file being gone, it ends with no event of the pointer.
    unwatch = store.subscribe(() => {
      if (store.state().gesture.kind === "idle") stop();
    });
  };
  going = { aim: () => aim, stop };
  /** What an event of the pointer came to; the canvas under it is not told of it once more. */
  const became = (state: ReturnType<CanvasStore["state"]>, event: Event) => {
    const isDrag = state.gesture.kind === "adding";
    if (isDrag && !dragged) {
      isNoClick();
      document.documentElement.dataset["carrying"] = "true";
      // From here on there is no click to lose, and outside the window it is told of too.
      document.documentElement.setPointerCapture(pointer);
      aim.target.onDrag(aim.card);
    }
    if (dragged) event.stopPropagation();
    if (state.gesture.kind === "idle") stop();
  };
  const told = (event: PointerEvent) => ({
    pointer,
    at: aim.target.pointAt(event),
    time: event.timeStamp,
    held: heldIn(event),
  });
  /** Over another canvas, the drag goes on there, as if it had been that one's from the start. */
  const aimed = (event: PointerEvent) => {
    if (!dragged || (isShown(aim.target) && isOver(aim.target, event))) return;
    const under = [...targets].find(
      (target) => target !== aim.target && isShown(target) && isOver(target, event),
    );
    // Moved on the way, the file is where the card has it by now.
    const path = carriedCard(aim.target.store.state())?.file;
    const next = under && path !== undefined ? aimAt(under, path) : undefined;
    if (next === undefined || aim.target.store.state().gesture.kind === "idle") return;
    unwatch?.();
    aim.target.store.send({ type: "cancel", pointer });
    aim = next;
    take();
    aim.target.onDrag(aim.card);
  };
  const letGo = (event: PointerEvent) => {
    if (aim.target.store.state().gesture.kind === "idle") {
      // It could not be taken: something else goes on there.
      stop();
      return;
    }
    aimed(event);
    if (!isShown(aim.target) || isUnderDialog()) {
      stop();
      return;
    }
    const done = aim.target.store.send({ type: "up", ...told(event) });
    const { asks } = done;
    // Let go far away with no move told of before, it was a drag all the same.
    if (asks === undefined || !("letClick" in asks)) isNoClick();
    became(done, event);
    if (done.selected.includes(aim.card.id)) aim.target.onAdded(aim.card.id);
  };
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== pointer) return;
      if (isLetGo(event)) {
        letGo(event);
        return;
      }
      aimed(event);
      became(
        aim.target.store.send({ type: "move", pressed: isPressed(event), ...told(event) }),
        event,
      );
    },
    options,
  );
  window.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerId === pointer && event.button === 0) letGo(event);
    },
    options,
  );
  window.addEventListener(
    "contextmenu",
    (event) => {
      // Another button in the middle of a drag: that goes on.
      if (!dragged) return;
      event.preventDefault();
      event.stopPropagation();
    },
    options,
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
          stop();
        }
      },
      options,
    );
  }
  // A dialog may open by a key in the middle of the drag; the event does not bubble.
  window.addEventListener(
    "toggle",
    () => {
      if (isUnderDialog()) stop();
    },
    options,
  );
  window.addEventListener(
    "keydown",
    (event) => {
      // The focus is on what was pressed, not on the canvas. Whatever is held: it calls it off.
      if (event.key !== "Escape" || aim.target.store.state().gesture.kind !== "adding") return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    },
    options,
  );
  take();
};

const listen = (signal: AbortSignal) => {
  /** The name pressed is to be dragged: nothing in it is selected, nor edited until it is a click. */
  let keepsFocus = false;
  document.addEventListener(
    "pointerdown",
    (event) => {
      keepsFocus = false;
      if (event.pointerType === "touch" || !startsGesture(event)) return;
      const path = pathAt(event.target);
      if (path === undefined) return;
      const shown = [...targets].filter(isShown);
      // Until it is over one, it is shown as on the one in use.
      const inOrder = [...shown.filter(isInUse), ...shown.filter((target) => !isInUse(target))];
      const [first] = inOrder.flatMap((target) => aimAt(target, path) ?? []);
      if (first === undefined) return;
      going?.stop();
      keepsFocus = event.target instanceof Element && pathOfRow(event.target) === undefined;
      follow(event, first);
    },
    { signal },
  );
  document.addEventListener(
    "mousedown",
    (event) => {
      if (keepsFocus) event.preventDefault();
      keepsFocus = false;
    },
    { signal },
  );
  // The browser would take the pointer away for a drag of its own: a row is a link.
  document.addEventListener(
    "dragstart",
    (event) => {
      if (pathAt(event.target) !== undefined) event.preventDefault();
    },
    { signal },
  );
};

/** `target` can be dragged onto from now on. Returns a function that says it no longer can. */
const addTarget = (target: Target): (() => void) => {
  targets.add(target);
  if (listening === undefined) {
    listening = new AbortController();
    listen(listening.signal);
  }
  return () => {
    targets.delete(target);
    if (going?.aim().target === target) going.stop();
    if (targets.size > 0) return;
    listening?.abort();
    listening = undefined;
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
    return addTarget({
      store,
      element,
      pointAt: (event) => pointAt(event),
      cardFor: (path) => cardFor(path),
      onPress: () => onPress(),
      onDrag: (card) => onDrag(card),
      onAdded: (id) => onAdded(id),
    });
  }, [store, element, enabled]);
};
