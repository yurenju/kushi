/**
 * 閱讀 and 編輯 (GLOSSARY, MobileShell in docs/design-system.md): with a
 * finger in the phone layout, a page with a text opens to be read, and is
 * written in once the person asks to. Anywhere else it can always be.
 */
import {
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { TAP_MS, type WindowPoint } from "../../editor/view/index.ts";
import { usePaneInUse } from "../panes/panes.tsx";
import { useBackCloses } from "./back-closes.ts";
import { usePhoneLayout } from "./phone-layout.ts";
import { useForTouch } from "./touch-screen.ts";

/** Whether texts open to be read here: in the phone layout, for a finger. A narrow window on a computer has a keyboard. */
export const useReads = (): boolean => {
  const phone = usePhoneLayout();
  const touch = useForTouch();
  return phone && touch;
};

/** The text of a page, as the shell sees it. */
export type PageText = {
  readonly editing: boolean;
  /** Undefined while it cannot be written in. Begins writing in it, at once, in the person's own gesture: an iPhone brings its keyboard only then. The caret goes where a tap at `point` is for. */
  readonly begin: ((point?: WindowPoint) => void) | undefined;
  /** Back to reading, where the page is. */
  readonly end: () => void;
};

/** How a page tells the shell of its text; undefined outside the shell. */
export const OfferTextContext = createContext<((text: PageText | undefined) => void) | undefined>(
  undefined,
);

/** Whether the page this is on is being read: what is written in place, such as a note's name, is not then. */
export const ReadingContext = createContext(false);
export const useIsReading = (): boolean => useContext(ReadingContext);

/** Whether the person writes in a page's text now, or in its name: as the window gets narrow, that goes on. */
const isWriting = (): boolean =>
  document.activeElement?.closest(".note-text-host, .task-text, .note-name-head") != null &&
  document.activeElement instanceof HTMLElement &&
  document.activeElement.isContentEditable;

/**
 * For a page with a text: whether it is read or written in now. It opens to
 * be read, unless it `startsWriting`, as a new note does. `begin` and `end`
 * do so in the editor; the system's back ends the writing first.
 */
export const usePageText = (text: {
  /** Whether there is a text that can be written in. */
  readonly canWrite: boolean;
  readonly startsWriting?: () => boolean;
  readonly begin: (point: WindowPoint | undefined) => void;
  readonly end: () => void;
}): { readonly reading: boolean; readonly end: () => void } => {
  const offer = useContext(OfferTextContext);
  const reads = useReads();
  const isInUse = usePaneInUse();
  const [editing, setEditing] = useState(() => text.startsWriting?.() ?? false);
  const [didRead, setDidRead] = useState(reads);
  if (didRead !== reads) {
    setDidRead(reads);
    // Writing goes on, though a phone's keyboard may be put away as it is turned.
    if (reads) setEditing((last) => last || (isInUse && isWriting()));
  }
  const begin = (point: WindowPoint | undefined) => {
    text.begin(point);
    setEditing(true);
  };
  const end = () => {
    if (!reads || !editing) return;
    // Its name is done with too, and the note renamed.
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && activeElement.closest(".note-name-head") !== null) {
      activeElement.blur();
    }
    text.end();
    setEditing(false);
  };
  const onBegin = useEffectEvent(begin);
  const onEnd = useEffectEvent(end);
  const { canWrite } = text;
  useLayoutEffect(() => {
    if (offer === undefined) return undefined;
    offer({
      editing,
      begin: canWrite ? (point) => onBegin(point) : undefined,
      end: () => onEnd(),
    });
    return () => offer(undefined);
  }, [canWrite, offer, editing]);
  useBackCloses(end, reads && editing, true);
  return { reading: reads && !editing, end };
};

/** How far apart in time, and how near each other, two taps are one double tap. */
const DOUBLE_TAP_MS = 320;
const DOUBLE_TAP_SLOP = 24;

/** What a tap does something else on than to the text. */
const INTERACTIVE =
  "a, button, input, textarea, select, label, summary, dialog, [popover], [role=button], [role=checkbox], [role=menuitem], [role=link], .kushi-link, .kushi-fold-toggle, .kushi-task-mark, .kushi-task-tag, [contenteditable]:not([contenteditable=false])";

/**
 * Tells which clicks in `element` are taps, which one after a long press is
 * not, and which of those are for ending a selection. `stop` once it is not asked any more.
 */
export const tapsOn = (
  element: HTMLElement,
): {
  readonly isTap: (click: MouseEvent) => boolean;
  readonly endsSelection: () => boolean;
  readonly stop: () => void;
} => {
  const isSelecting = () => document.getSelection()?.isCollapsed === false;
  /** Something was selected as the finger went down. */
  let wasSelecting = false;
  let downAt = 0;
  const onPointerDown = (event: PointerEvent) => {
    downAt = event.timeStamp;
    wasSelecting = isSelecting();
  };
  element.addEventListener("pointerdown", onPointerDown, { capture: true });
  return {
    isTap: ({ timeStamp }) => timeStamp - downAt < TAP_MS,
    endsSelection: () => wasSelecting || isSelecting(),
    stop: () => element.removeEventListener("pointerdown", onPointerDown, { capture: true }),
  };
};

/**
 * Tells of each tap on the page in `area` that is for no more than the page
 * itself, with the one before it of a double tap. Told by the clicks the
 * browser makes of taps: a scroll and a tap the editor took (`attachTapping`)
 * make none, and one after a long press is no tap.
 */
export const useTaps = (
  area: RefObject<HTMLElement | null>,
  active: boolean,
  onTap: (tap: {
    readonly point: WindowPoint;
    readonly target: Element;
    readonly second: boolean;
  }) => void,
): void => {
  const tapped = useEffectEvent(onTap);
  useEffect(() => {
    const element = area.current;
    if (element === null || !active) return undefined;
    let last: { readonly x: number; readonly y: number; readonly at: number } | undefined;
    const taps = tapsOn(element);
    const onClick = (event: MouseEvent) => {
      const { target, clientX: x, clientY: y, timeStamp: at } = event;
      if (!taps.isTap(event)) return;
      const before = last;
      last = undefined;
      if (!(target instanceof Element) || event.button !== 0) return;
      if (target.closest(INTERACTIVE) !== null || target.closest("main") === null) return;
      const second =
        before !== undefined &&
        at - before.at < DOUBLE_TAP_MS &&
        Math.hypot(x - before.x, y - before.y) < DOUBLE_TAP_SLOP;
      // A mouse's double click selects the word.
      if (!second && taps.endsSelection()) return;
      if (!second) last = { x, y, at };
      // For a word marked in the text (重複的字詞): twice is still to write there.
      if (!second && event.defaultPrevented) return;
      tapped({ point: { x, y }, target, second });
    };
    element.addEventListener("click", onClick);
    return () => {
      taps.stop();
      element.removeEventListener("click", onClick);
    };
  }, [area, active]);
};

/** Whether a tap on `target` at `point` is on the page's text, or on the blank space under it. */
export const isOnText = (target: Element, { y }: WindowPoint): boolean => {
  if (target.closest(".note-text-host, .task-text") !== null) return true;
  const text = target.closest("main")?.querySelector(".note-text-host, .task-text");
  return text != null && target.contains(text) && y >= text.getBoundingClientRect().bottom;
};

/** The texts the panes offer, by pane. */
export const usePageTexts = <Id>(): readonly [
  ReadonlyMap<Id, PageText>,
  (pane: Id, text: PageText | undefined) => void,
] => {
  const [texts, setTexts] = useState<ReadonlyMap<Id, PageText>>(new Map());
  const offer = useCallback((pane: Id, text: PageText | undefined) => {
    setTexts((last) => {
      const next = new Map(last);
      if (text === undefined) next.delete(pane);
      else next.set(pane, text);
      return next;
    });
  }, []);
  return useMemo(() => [texts, offer] as const, [texts, offer]);
};
