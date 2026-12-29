/**
 * Dragging a task to another day with the mouse (改期, docs/design-system.md):
 * from its row in any pane (窗格) onto a day of 一週 or 一個月. It says what
 * its menu of days does, and changes nothing else.
 *
 * It listens on the page, and captures the pointer only once it is a drag:
 * a press that is none is to open the task, or have it done, as ever. Not the
 * browser's own drag and drop, which would have the editor and the canvas
 * take what is dragged for text, or a file.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Day, isDay, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";
import { isLetGo, isPressed, startsGesture, withoutClick } from "../shell/pointer-press.ts";
import { besideRow, focusOnTasks } from "./task-focus.ts";
import { useTaskStore } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";
import "../styles/task-drag.css";

/** Has a row drag its task: spread it on the row. */
export const dragsTask = ({ id }: Task) => ({ "data-drags-task": id });

/** Has a task be dropped on what shows `day`: spread it on that. */
export const takesTasks = (day: Day) => ({ "data-takes-tasks": day });

/** How far the pointer goes, in pixels, before a press is a drag. */
const DRAG_DISTANCE = 4;

/** What has a press for itself: what is typed in, menus and dialogs. */
const KEEPS_PRESS =
  'input, textarea, select, dialog, [popover], [contenteditable]:not([contenteditable="false"])';

type At = { readonly x: number; readonly y: number };

/** The row a press on `target` may drag. */
const rowAt = (target: EventTarget | null): HTMLElement | undefined => {
  if (!(target instanceof Element) || target.closest(KEEPS_PRESS) !== null) return undefined;
  // The innermost row: one that is not to be dragged keeps the press from the one it is in.
  const row = target.closest<HTMLElement>(".task-row");
  return row?.dataset["dragsTask"] === undefined ? undefined : row;
};

/** What of the page takes tasks at the point, if anything. */
const takerAt = ({ x, y }: At): HTMLElement | undefined =>
  document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-takes-tasks]") ?? undefined;

const dayOf = (taker: HTMLElement | undefined): Day | undefined => {
  const day = taker?.dataset["takesTasks"];
  return day !== undefined && isDay(day) ? day : undefined;
};

/** How near the top or the bottom of what scrolls, in pixels, the pointer has it scroll. */
const EDGE = 48;
/** How far it scrolls with each frame at the very edge, in pixels. */
const FASTEST = 14;

/** Scrolls the days under the point on while it is near the top or the bottom of what they scroll in: not all may be in sight. */
const scrollAt = ({ x, y }: At): void => {
  for (let one = document.elementFromPoint(x, y); one !== null; one = one.parentElement) {
    if (one.scrollHeight <= one.clientHeight) continue;
    if (!/auto|scroll/u.test(getComputedStyle(one).overflowY)) continue;
    if (one.querySelector("[data-takes-tasks]") === null) return;
    const { top, bottom } = one.getBoundingClientRect();
    const past = Math.max(0, EDGE - (bottom - y)) - Math.max(0, EDGE - (y - top));
    one.scrollTop += Math.round((Math.max(-EDGE, Math.min(EDGE, past)) / EDGE) * FASTEST);
    return;
  }
};

type Carried = { readonly name: string; readonly at: At };

/** Follows `press` on a row until it is over. */
const follow = (
  press: PointerEvent,
  told: {
    /** It is a drag, or moved on. */
    readonly onMove: (at: At) => void;
    /** The day of `taker`, if it has one that would be another for the task. */
    readonly dayIn: (taker: HTMLElement | undefined) => Day | undefined;
    readonly onDrop: (day: Day) => void;
    /** It is over, whatever became of it. */
    readonly onEnd: () => void;
  },
): (() => void) => {
  const root = document.documentElement;
  const { pointerId: pointer } = press;
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  let at: At = { x: press.clientX, y: press.clientY };
  const from = at;
  let dragged = false;
  let marked: HTMLElement | undefined;
  const mark = (taker: HTMLElement | undefined) => {
    if (marked === taker) return;
    delete marked?.dataset["taking"];
    marked = taker;
    if (marked !== undefined) marked.dataset["taking"] = "";
  };
  const aim = (): Day | undefined => {
    const taker = takerAt(at);
    const day = told.dayIn(taker);
    mark(day === undefined ? undefined : taker);
    return day;
  };
  let frame = 0;
  const scrollOn = () => {
    scrollAt(at);
    frame = requestAnimationFrame(scrollOn);
  };
  const stop = () => {
    if (over.signal.aborted) return;
    over.abort();
    cancelAnimationFrame(frame);
    mark(undefined);
    delete root.dataset["carrying"];
    if (root.hasPointerCapture(pointer)) root.releasePointerCapture(pointer);
    told.onEnd();
  };
  const move = (event: PointerEvent) => {
    at = { x: event.clientX, y: event.clientY };
    if (!dragged) {
      if (Math.hypot(at.x - from.x, at.y - from.y) <= DRAG_DISTANCE) return;
      dragged = true;
      withoutClick();
      root.dataset["carrying"] = "true";
      // From here on there is no click to lose, and outside the window it is told of too.
      root.setPointerCapture(pointer);
      frame = requestAnimationFrame(scrollOn);
    }
    told.onMove(at);
    aim();
  };
  const letGo = (event: PointerEvent) => {
    // Let go far away with no move told of before, it was a drag all the same.
    move(event);
    const day = dragged ? aim() : undefined;
    stop();
    if (day !== undefined) told.onDrop(day);
  };
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== pointer) return;
      if (isLetGo(event)) letGo(event);
      else if (isPressed(event)) {
        move(event);
        // Its release is not kept from the others: a row edited until now closes with it (`useLeaving`).
        if (dragged) event.stopPropagation();
      }
      // Let go where nothing was told of it.
      else stop();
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
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    window.addEventListener(
      type,
      (event) => {
        if (event.pointerId !== pointer) return;
        // Chromium takes it away when another button comes up in the middle of the drag.
        if (type === "lostpointercapture" && isPressed(event)) root.setPointerCapture(pointer);
        else stop();
      },
      options,
    );
  }
  // Scrolled, by the wheel too, another day comes under the pointer.
  window.addEventListener("scroll", () => dragged && aim(), options);
  // Nothing is selected on the way, nor does the browser drag what is.
  for (const type of ["selectstart", "dragstart"] as const) {
    window.addEventListener(type, (event) => event.preventDefault(), options);
  }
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
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !dragged) return;
      event.preventDefault();
      event.stopPropagation();
      stop();
    },
    options,
  );
  return stop;
};

/** Has the tasks of every pane be dragged to another day; draws the one that is. */
export const TaskDrag = () => {
  const store = useTaskStore();
  const [carried, setCarried] = useState<Carried>();
  const shown = useRef<HTMLDivElement>(null);
  const follows = useRef<() => void>(undefined);

  /** The task `id` while its day can be changed: it may be done by now, or gone. */
  const taskNow = (id: string): Task | undefined => {
    const { file, off } = store.getSnapshot();
    const task =
      off === undefined ? file.tasks.find((one) => one.id === id && !one.deleted) : undefined;
    return task?.status === "open" ? task : undefined;
  };
  const drop = (id: string, rowId: string, day: Day) => {
    const beside = besideRow(rowId);
    // Drawn at once: its row, on the other day, is another that takes the focus.
    flushSync(() => store.change(id, { day }));
    const title = document.getElementById(taskTitleId(rowId));
    if (title === null) focusOnTasks(beside);
    else if (!hasFocusOnScreen()) focusAndShow(title, false);
  };
  const onPress = useEffectEvent((event: PointerEvent) => {
    if (event.pointerType !== "mouse" || !startsGesture(event)) return;
    const row = rowAt(event.target);
    const id = row?.dataset["dragsTask"];
    if (row === undefined || id === undefined) return;
    // With no day to drop it on, there is nothing to drag it for.
    if (document.querySelector("[data-takes-tasks]") === null) return;
    const task = taskNow(id);
    if (task === undefined) return;
    follows.current?.();
    follows.current = follow(event, {
      onMove: (at) => setCarried({ name: taskName(task), at }),
      dayIn: (taker) => {
        const day = dayOf(taker);
        const now = taskNow(id);
        return now === undefined || now.day === day ? undefined : day;
      },
      onDrop: (day) => drop(id, row.id, day),
      onEnd: () => setCarried(undefined),
    });
  });
  useEffect(() => {
    const listening = new AbortController();
    document.addEventListener("pointerdown", (event) => onPress(event), {
      signal: listening.signal,
    });
    return () => {
      listening.abort();
      follows.current?.();
    };
  }, []);

  const at = carried?.at;
  useLayoutEffect(() => {
    if (at !== undefined && shown.current !== null) {
      shown.current.style.translate = `${at.x}px ${at.y}px`;
    }
  }, [at]);
  return (
    carried !== undefined && (
      <div ref={shown} className="task-carried" aria-hidden="true">
        {carried.name}
      </div>
    )
  );
};
