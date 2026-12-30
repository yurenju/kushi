/**
 * Dragging a file of the vault onto what a pane (窗格) shows: onto a canvas
 * (白板) or into a note. From the sidebar, the note list (最近修改) or the
 * file tree, or by its name in another pane. What becomes of it there is the
 * target's (`Taken`); here is only what the browser needs for it.
 *
 * It listens on the page, and captures the pointer only once it is a drag:
 * before, that would take the click from what was pressed, and a press that
 * is no drag is to open the note as ever, or edit its name.
 *
 * With several targets on screen the drag is one: only the one under the
 * pointer, or the last it was over, is told of it, so that nothing is drawn
 * in the others.
 */
import { isLetGo, isPressed, startsGesture, withoutClick } from "./pointer-press.ts";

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

/** A file on its way onto a target, from the press it may come of. */
export type Taken = {
  /** `pressed`: it may still be a click; `over`: also when called off by something else, as the file being gone. */
  readonly state: () => "pressed" | "dragging" | "over";
  /** Where the file is by now: it may be moved on the way. */
  readonly path: () => string | undefined;
  /** It is a drag, and drawn as one from now on. */
  readonly onDrag: () => void;
  readonly move: (event: PointerEvent) => void;
  /** Let go of, over the target or not. Returns whether it was only a click. */
  readonly letGo: (event: PointerEvent) => boolean;
  readonly cancel: () => void;
  /** Calls `listener` when `state` may have changed otherwise. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
};

/** What is on screen that files can be dragged onto. */
export type FileTarget = {
  readonly element: HTMLElement;
  /** What takes the file at `path` as `press` presses it; undefined when it is not one to put there. */
  readonly aim: (path: string) => ((press: PointerEvent) => Taken) | undefined;
};

/** One of them, and how it takes the file as the drag came to it. */
type Aim = { readonly target: FileTarget; readonly take: (press: PointerEvent) => Taken };

/** Every one there is, in no order. */
const targets = new Set<FileTarget>();
let listening: AbortController | undefined;
/** The drag going on, or the press one may come of: which target has it, and how to end it. */
let going: { readonly aim: () => Aim; readonly stop: () => void } | undefined;

/** One with no size is hidden, as there is no room for its pane; what is told of the pointer says nothing of it then. */
const isShown = ({ element }: FileTarget): boolean => element.clientWidth > 0;

const isInUse = ({ element }: FileTarget): boolean =>
  element.closest('.pane[data-used="true"]') !== null;

const isOver = ({ element }: FileTarget, { clientX, clientY }: PointerEvent): boolean => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return left <= clientX && clientX <= right && top <= clientY && clientY <= bottom;
};

const aimAt = (target: FileTarget, path: string): Aim | undefined => {
  const take = target.aim(path);
  return take && { target, take };
};

/** Whether a dialog lies over them: nothing is let go under it. */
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
  let taken = first.take(press);
  let unwatch: (() => void) | undefined;
  const stop = () => {
    going = undefined;
    unwatch?.();
    over.abort();
    delete document.documentElement.dataset["carrying"];
    taken.cancel();
  };
  const watch = () => {
    // Called off by something else, as its file being gone, it ends with no event of the pointer.
    unwatch = taken.subscribe(() => {
      if (taken.state() === "over") stop();
    });
  };
  going = { aim: () => aim, stop };
  /** What an event of the pointer came to; what is under it is not told of it once more. */
  const became = (event: Event) => {
    if (taken.state() === "dragging" && !dragged) {
      isNoClick();
      document.documentElement.dataset["carrying"] = "true";
      // From here on there is no click to lose, and outside the window it is told of too.
      document.documentElement.setPointerCapture(pointer);
      taken.onDrag();
    }
    if (dragged) event.stopPropagation();
    if (taken.state() === "over") stop();
  };
  /** Over another target, the drag goes on there, as if it had been that one's from the start. */
  const aimed = (event: PointerEvent) => {
    if (!dragged || (isShown(aim.target) && isOver(aim.target, event))) return;
    const under = [...targets].find(
      (target) => target !== aim.target && isShown(target) && isOver(target, event),
    );
    const path = taken.path();
    const next = under && path !== undefined ? aimAt(under, path) : undefined;
    if (next === undefined || taken.state() === "over") return;
    unwatch?.();
    taken.cancel();
    aim = next;
    taken = next.take(press);
    watch();
    taken.onDrag();
  };
  const letGo = (event: PointerEvent) => {
    if (taken.state() === "over") {
      // It could not be taken: something else goes on there.
      stop();
      return;
    }
    aimed(event);
    if (!isShown(aim.target) || isUnderDialog()) {
      stop();
      return;
    }
    // Let go far away with no move told of before, it was a drag all the same.
    if (!taken.letGo(event)) isNoClick();
    became(event);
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
      taken.move(event);
      became(event);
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
      // The focus is on what was pressed, not on the target. Whatever is held: it calls it off.
      if (event.key !== "Escape" || taken.state() !== "dragging") return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    },
    options,
  );
  watch();
};

/** Until it is over one, a file is shown as on the one in use. */
const firstAim = (path: string): Aim | undefined => {
  const shown = [...targets].filter(isShown);
  const inOrder = [...shown.filter(isInUse), ...shown.filter((target) => !isInUse(target))];
  return inOrder.flatMap((target) => aimAt(target, path) ?? [])[0];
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
      const first = firstAim(path);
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
      const path = pathAt(event.target);
      if (path !== undefined && firstAim(path) !== undefined) event.preventDefault();
    },
    { signal },
  );
};

/** `target` can be dragged onto from now on. Returns a function that says it no longer can. */
export const addFileTarget = (target: FileTarget): (() => void) => {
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
