import {
  comparePositions,
  type EditorState,
  findRepeatedWords,
  isCollapsed,
  marksOf,
  nearestPlace,
  orderedRange,
  placesOfText,
  readLengthOf,
  type RepeatedWord,
  type RepeatedWordsOptions,
  type Selection,
  selectedForPlaces,
  type WordPlace,
} from "@kushi/core/editor/core/index.ts";
import {
  attachTapping,
  createWordMarks,
  type EditorView,
  type WindowPoint,
  type WordMark,
  type WordMarks,
} from "../../editor/view/index.ts";
import { typingAreaAt } from "../shell/typing-area.ts";

/** The one word, or the text selected, that is looked at: only it is marked. */
export type LookedAt = {
  readonly kind: "word" | "selected";
  readonly key: string;
  readonly word: string;
  readonly colour: number;
  readonly places: readonly WordPlace[];
  /** Which of its places is looked at now. */
  readonly index: number;
};

export type WordsShown = {
  readonly words: readonly RepeatedWord[];
  /** How many characters are read of the note, for where in it each place is. */
  readonly length: number;
  readonly lookedAt: LookedAt | undefined;
};

/** 重複的字詞 as they are marked in the note of one pane (窗格). */
export type MarkedWords = {
  readonly shown: () => WordsShown;
  readonly subscribe: (listener: () => void) => () => void;
  readonly setOptions: (options: RepeatedWordsOptions) => void;
  /** Marks every place of the word `key` in its strong colour, as long as it is pointed at; undefined for none. */
  readonly pointAt: (key: string | undefined) => void;
  /** Looks at the word `key` alone, from its first place on; at that one already, at all of them again. */
  readonly toggle: (key: string) => void;
  /** Goes on to the next place of what is looked at, or with -1 back to the last, round the end. */
  readonly step: (by: 1 | -1) => void;
  /** All the words are marked again. */
  readonly showAll: () => void;
  /** Marks them from now on. Returns what takes it all away. */
  readonly start: () => () => void;
};

/** How long a selection rests before it is looked for. */
const SELECTED_FOR_MS = 150;

/** Found faster than this, the marks are there with what is typed. In a longer note they wait for typing to pause, which they would slow down. */
const FAST_MS = 8;
const PAUSE_MS = 300;

/** The colour of the text selected, which is no word with one of its own. */
const SELECTED_COLOUR = 4;

/** How near the edges of what is in sight a place may be before the page scrolls to it. */
const CLEAR_OF_EDGE = 40;

const isSameSelection = (a: Selection, b: Selection): boolean =>
  comparePositions(a.anchor, b.anchor) === 0 && comparePositions(a.focus, b.focus) === 0;

/** Whether something is over the page, which Esc closes first. */
const isCovered = (): boolean =>
  document.querySelector('dialog[open], [popover="auto"]:popover-open') !== null;

export const createMarkedWords = ({
  host,
  view,
  inUse,
  options: optionsAtFirst,
}: {
  /** What the note's editor is in. */
  readonly host: HTMLElement;
  /** That editor; another one once what it is to show is read again. */
  readonly view: () => EditorView | undefined;
  /** Whether the pane is the one in use: Esc is for that one. */
  readonly inUse: () => boolean;
  readonly options: RepeatedWordsOptions;
}): MarkedWords => {
  let options = optionsAtFirst;
  let shown: WordsShown = { words: [], length: 0, lookedAt: undefined };
  const listeners = new Set<() => void>();
  let pointedAt: string | undefined;
  /** What `shown` was found in, and with. */
  let foundIn: { readonly note: unknown; readonly options: RepeatedWordsOptions } | undefined;
  /** The marks that are drawn, for what is pressed. */
  let marks: readonly WordMark[] = [];
  /** How long the last time took. */
  let took = 0;
  /** What was selected as it was last looked for. */
  let selectedLast: Selection | undefined;

  const typingArea = typingAreaAt(host);

  let drawnIn: { readonly root: HTMLElement; readonly marks: WordMarks } | undefined;
  /** What draws in the editor there is now. */
  const drawing = (): WordMarks | undefined => {
    const root = view()?.element;
    if (drawnIn?.root !== root) {
      drawnIn?.marks.clear();
      drawnIn = root && { root, marks: createWordMarks(root) };
    }
    return drawnIn?.marks;
  };

  const marksNow = (): readonly WordMark[] => {
    const { words, lookedAt } = shown;
    if (lookedAt !== undefined) {
      const { places, colour, index } = lookedAt;
      return places.map((place, at) => ({ place, colour, as: at === index ? "now" : "each" }));
    }
    const pointed = words.find(({ key }) => key === pointedAt);
    const { colour } = pointed ?? { colour: 0 };
    return [
      ...marksOf(words).map(({ word, place }): WordMark => ({
        place,
        colour: word.colour,
        as: "word",
      })),
      ...(pointed?.places ?? []).map((place): WordMark => ({ place, colour, as: "each" })),
    ];
  };
  const draw = () => {
    marks = marksNow();
    drawing()?.draw(marks, shown.lookedAt !== undefined);
  };
  let telling: ReturnType<typeof setTimeout> | undefined;
  const tell = () => {
    clearTimeout(telling);
    for (const listener of listeners) listener();
  };
  const show = (next: WordsShown) => {
    shown = next;
    draw();
    tell();
  };
  const lookAt = (lookedAt: LookedAt | undefined) => {
    if (lookedAt === shown.lookedAt) return;
    show({ ...shown, lookedAt });
  };

  /** The text selected in `note`, and everywhere else it is; undefined where it is none to look for. */
  const selectedIn = (note: EditorState["note"], selected: Selection): LookedAt | undefined => {
    const text = isCollapsed(selected) ? undefined : selectedForPlaces(note, selected);
    if (text === undefined) return undefined;
    const places = placesOfText(note, text);
    const { start } = orderedRange(selected);
    const index = places.findIndex(({ line, to }) => line === start.line && to > start.column);
    return {
      kind: "selected",
      key: text,
      word: text,
      colour: SELECTED_COLOUR,
      places,
      index: Math.max(index, 0),
    };
  };

  /** What is looked at, in the note as it is by now. */
  const stillLookedAt = (
    words: readonly RepeatedWord[],
    { note, selection }: EditorState,
  ): LookedAt | undefined => {
    const { lookedAt } = shown;
    if (lookedAt === undefined) return undefined;
    if (lookedAt.kind === "selected") return selectedIn(note, selection);
    const word = words.find(({ key }) => key === lookedAt.key);
    const at = lookedAt.places[lookedAt.index]?.at ?? 0;
    return word && { ...lookedAt, ...word, index: nearestPlace(word.places, at) };
  };

  /** Finds the words of the note as it is now, unless it is as it was, and draws them where they are. */
  const update = () => {
    const editor = view();
    // While an input method composes, the browser writes in the page: the note has it once that ends.
    if (editor === undefined || editor.composing()) return;
    const start = performance.now();
    const state = editor.state();
    const { note } = state;
    if (foundIn?.note === note && foundIn.options === options) draw();
    else {
      const words = findRepeatedWords(note, options, shown.words);
      const isTyped = foundIn?.options === options;
      foundIn = { note, options };
      const lookedAt = stillLookedAt(words, state);
      const next = { words, length: readLengthOf(note), lookedAt };
      if (isTyped && lookedAt === undefined && shown.lookedAt === undefined) {
        // The marks go along with what is typed; the list, which is long, waits for a pause.
        shown = next;
        draw();
        clearTimeout(telling);
        telling = setTimeout(tell, PAUSE_MS);
      } else show(next);
      took = performance.now() - start;
    }
  };

  let frame: number | undefined;
  let pause: ReturnType<typeof setTimeout> | undefined;
  /** `update`, before what changed is painted, or in a long note once it stops changing. */
  const updateSoon = () => {
    clearTimeout(pause);
    if (took > FAST_MS) {
      pause = setTimeout(update, PAUSE_MS);
      return;
    }
    frame ??= requestAnimationFrame(() => {
      frame = undefined;
      update();
    });
  };
  // Whatever draws a line again takes the marks on it away, not only an edit.
  const redrawn = new MutationObserver(updateSoon);

  /** Has the place looked at in sight, unfolded. */
  const reveal = () => {
    const { lookedAt } = shown;
    const place = lookedAt?.places[lookedAt.index];
    if (place === undefined) return;
    view()?.unfoldAt({ line: place.line, column: place.from });
    const box = drawing()?.boxOf(place);
    const area = typingArea.now();
    if (box === undefined || area === undefined) return;
    const isInSight =
      box.top >= area.top + CLEAR_OF_EDGE && box.bottom <= area.bottom - CLEAR_OF_EDGE;
    if (isInSight) return;
    const scroller = typingArea.scroller?.() ?? document.scrollingElement;
    const to = area.top + (area.bottom - area.top) / 3;
    scroller?.scrollBy({ top: box.top - to, behavior: "instant" });
  };

  const showAll = () => lookAt(undefined);

  const lookAtWord = (word: RepeatedWord, index: number) =>
    lookAt({ ...word, kind: "word", index });

  const markAt = (point: WindowPoint) => drawing()?.markAt(marks, point);

  /** The text was pressed at `point`, not to select. */
  const press = (point: WindowPoint) => {
    const { lookedAt, words } = shown;
    const mark = markAt(point);
    const word =
      mark &&
      words.find(({ key, places }) =>
        lookedAt === undefined
          ? places.includes(mark.place)
          : lookedAt.kind === "word" && key === lookedAt.key,
      );
    const index = mark === undefined ? -1 : (word?.places.indexOf(mark.place) ?? -1);
    if (word === undefined || index === -1 || index === lookedAt?.index) showAll();
    else lookAtWord(word, index);
  };

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    // What was dragged over, or pressed twice, is selected.
    if (document.getSelection()?.isCollapsed === false) return;
    const point = { x: event.clientX, y: event.clientY };
    // It is for the words then, not for the page.
    if (shown.lookedAt !== undefined || markAt(point) !== undefined) event.preventDefault();
    press(point);
  };

  let pointFrame: number | undefined;
  const pointAt = (key: string | undefined) => {
    if (key === pointedAt) return;
    pointedAt = key;
    if (shown.lookedAt === undefined) draw();
  };
  /** What is pointed at in the text, and not in the list. */
  let pointedAtInText: string | undefined;
  const notPointing = () => {
    if (pointFrame !== undefined) cancelAnimationFrame(pointFrame);
    pointFrame = undefined;
    // The list has said already what the mouse went to, if it went there.
    if (pointedAt === pointedAtInText) pointAt(undefined);
    pointedAtInText = undefined;
  };
  const onPointerMove = ({ pointerType, buttons, clientX: x, clientY: y }: PointerEvent) => {
    if (pointerType === "touch" || buttons !== 0 || pointFrame !== undefined) return;
    pointFrame = requestAnimationFrame(() => {
      pointFrame = undefined;
      // While one word is looked at too: this is what is pointed at once it no longer is.
      const place = markAt({ x, y })?.place;
      const word = place && shown.words.find(({ places }) => places.includes(place));
      pointedAtInText = word?.key;
      pointAt(pointedAtInText);
    });
  };

  /** What is selected in the text is looked for in all of it. */
  const lookForSelected = () => {
    const editor = view();
    const selection = document.getSelection();
    if (editor === undefined || editor.composing() || selection === null) return;
    const isIn = (node: Node | null) => node !== null && editor.element.contains(node);
    if (!isIn(selection.anchorNode) || !isIn(selection.focusNode)) return;
    const { note, selection: selected } = editor.state();
    if (selectedLast !== undefined && isSameSelection(selectedLast, selected)) return;
    selectedLast = selected;
    const found = selectedIn(note, selected);
    if (found !== undefined) lookAt(found);
    else if (shown.lookedAt?.kind === "selected") showAll();
  };
  let resting: ReturnType<typeof setTimeout> | undefined;
  const onSelectionChange = () => {
    clearTimeout(resting);
    resting = setTimeout(lookForSelected, SELECTED_FOR_MS);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (shown.lookedAt === undefined || !inUse() || isCovered()) return;
    event.preventDefault();
    showAll();
  };

  let scrollFrame: number | undefined;
  /** Other text is near the window by now, which has its marks only then. */
  const onScroll = () => {
    scrollFrame ??= requestAnimationFrame(() => {
      scrollFrame = undefined;
      if (view()?.composing() === false) draw();
    });
  };

  const onCompositionEnd = () => void view()?.settled().then(updateSoon);

  return {
    shown: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setOptions: (next) => {
      options = next;
      if (shown.lookedAt?.kind === "word") shown = { ...shown, lookedAt: undefined };
      update();
    },
    pointAt: (key) => {
      pointedAtInText = undefined;
      pointAt(key);
    },
    toggle: (key) => {
      const word = shown.words.find((one) => one.key === key);
      const { lookedAt } = shown;
      if (word === undefined || (lookedAt?.kind === "word" && lookedAt.key === key)) {
        showAll();
        return;
      }
      lookAtWord(word, 0);
      reveal();
    },
    step: (by) => {
      const { lookedAt } = shown;
      if (lookedAt === undefined) return;
      const { length } = lookedAt.places;
      lookAt({ ...lookedAt, index: (lookedAt.index + by + length) % length });
      reveal();
    },
    showAll,
    start: () => {
      redrawn.observe(host, { childList: true, characterData: true, subtree: true });
      const page = host.closest<HTMLElement>("main") ?? host;
      page.addEventListener("click", onClick);
      host.addEventListener("pointermove", onPointerMove);
      host.addEventListener("pointerleave", notPointing);
      host.addEventListener("compositionend", onCompositionEnd);
      document.addEventListener("selectionchange", onSelectionChange);
      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("scroll", onScroll, { capture: true, passive: true });
      window.addEventListener("resize", onScroll);
      // With no caret in the text yet, a finger looks at a word without the keyboard coming up over it.
      const stopTapping = attachTapping(host, (target, point) => {
        if (target instanceof Element && target.closest("button, a, input") !== null)
          return undefined;
        if (view()?.element === document.activeElement) return undefined;
        if (shown.lookedAt === undefined && markAt(point) === undefined) return undefined;
        return () => press(point);
      });
      update();
      // The first time is slower than those after it.
      took = 0;
      return () => {
        redrawn.disconnect();
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
        if (pointFrame !== undefined) cancelAnimationFrame(pointFrame);
        clearTimeout(pause);
        clearTimeout(telling);
        clearTimeout(resting);
        page.removeEventListener("click", onClick);
        host.removeEventListener("pointermove", onPointerMove);
        host.removeEventListener("pointerleave", notPointing);
        host.removeEventListener("compositionend", onCompositionEnd);
        document.removeEventListener("selectionchange", onSelectionChange);
        document.removeEventListener("keydown", onKeyDown);
        document.removeEventListener("scroll", onScroll, { capture: true });
        window.removeEventListener("resize", onScroll);
        if (scrollFrame !== undefined) cancelAnimationFrame(scrollFrame);
        stopTapping();
        drawnIn?.marks.clear();
      };
    },
  };
};
