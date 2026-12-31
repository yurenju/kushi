/** The keyboard focus on an open canvas (白板): on what lies on it, or on the canvas itself. */
import {
  type FocusEvent,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { nextOnTab, shownArea } from "@kushi/core/core/canvas/index.ts";
import { nodeOf } from "./canvas-input.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";

/** The card, the group or the edge `id` in `pane`, or without it there `pane` itself. */
const elementIn = (pane: HTMLElement | null, id: string): HTMLElement | SVGElement | null => {
  for (const kind of ["[data-card], [data-group]", "[data-edge]"]) {
    const all = pane?.querySelectorAll<HTMLElement | SVGElement>(kind) ?? [];
    const element = Array.from(all).find((each) => nodeOf(each) === id);
    if (element !== undefined) return element;
  }
  return pane;
};

export type CanvasFocus = {
  /** The card, the group or the edge with the focus. */
  readonly focused: string | undefined;
  /** Puts the focus on `id`, a card, a group or an edge. */
  readonly focusOn: (id: string) => void;
  readonly focusPane: () => void;
  /** Puts what was added at the keys' disposal, but not while they are used elsewhere. */
  readonly focusAdded: (id: string) => void;
  /** Tab from `from`, a `step` on or back, goes over all that lies on the canvas; false where it leaves it. */
  readonly focusNext: (from: string | undefined, step: 1 | -1) => boolean;
  /** From here on Tab goes over the edges of `node`, before it goes on from there (選取連線). */
  readonly goOverEdgesOf: (node: string) => void;
  /** Escape was pressed: the canvas has the focus, and Tab leaves it from there. */
  readonly leave: () => void;
  readonly onFocus: (event: FocusEvent<HTMLElement>) => void;
  readonly onBlur: (event: FocusEvent<HTMLElement>) => void;
};

/** `writtenIn`: what is written in now, a card, an edge or a group, which holds the focus until it is over. */
export const useCanvasFocus = (
  store: CanvasStore,
  pane: RefObject<HTMLElement | null>,
  writtenIn: string | undefined,
): CanvasFocus => {
  const [focused, setFocused] = useState<string>();
  /** Tab leaves the canvas from where the focus is, rather than go on over what lies on it. */
  const leaving = useRef(false);
  /** The card or the group whose edges Tab goes over. */
  const edgesOf = useRef<string>(undefined);

  // Its editor took the focus with it, where nothing else has it: the keys go on from the card, the edge or the group.
  const lastWritten = useRef(writtenIn);
  useLayoutEffect(() => {
    const { current } = lastWritten;
    lastWritten.current = writtenIn;
    if (current === undefined || writtenIn !== undefined) return;
    if (document.activeElement !== document.body) return;
    elementIn(pane.current, current)?.focus({ preventScroll: true });
  }, [pane, writtenIn]);

  const focusOn = useCallback(
    (id: string) => {
      // Drawn first, wherever it is.
      flushSync(() => setFocused(id));
      elementIn(pane.current, id)?.focus({ preventScroll: true });
    },
    [pane],
  );
  const focusPane = useCallback(() => pane.current?.focus({ preventScroll: true }), [pane]);

  return {
    focused,
    focusOn,
    focusPane,
    focusAdded: (id) => {
      const { activeElement } = document;
      if (activeElement === document.body || pane.current?.contains(activeElement) === true) {
        focusOn(id);
      }
    },
    focusNext: (from, step) => {
      if (leaving.current) return false;
      const { canvas, view, size } = store.state();
      const next = nextOnTab(canvas, shownArea(view, size), from, edgesOf.current, step);
      if (next === undefined) return false;
      focusOn(next);
      store.send({ type: "focus", node: next });
      return true;
    },
    goOverEdgesOf: (node) => {
      edgesOf.current = node;
    },
    leave: () => {
      focusPane();
      leaving.current = true;
    },
    onFocus: ({ target }) => {
      setFocused(nodeOf(target));
      if (target !== pane.current) leaving.current = false;
    },
    onBlur: ({ target }) => {
      // It keeps the focus while the window has none.
      if (document.activeElement === target) return;
      setFocused(undefined);
      leaving.current = false;
    },
  };
};
