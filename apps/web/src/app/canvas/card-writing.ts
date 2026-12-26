/**
 * What is being written on an open canvas (白板): a text card (文字卡片) with
 * Kushi's editor in it, or the text of an edge (連線) or the name of a group
 * (群組) in a box of its own (`label`); one of them at a time. The state
 * machine holds the text (`Writing`, `Labelling`), so it is saved, undone and
 * drawn like all else on the canvas; the editor holds what only it can: the
 * caret, the composition in progress, what is folded.
 */
import { type CanvasState, cardById, isWrittenIn } from "@kushi/core/core/canvas/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import type { Replacement } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import {
  type EditorOptions,
  type EditorView,
  type LinkFiles,
  mountEditor,
} from "../../editor/view/index.ts";
import { caretNear } from "../vault/caret-near.ts";
import { devEditorOptions, showInDev } from "../vault/shown-in-dev.ts";
import type { CanvasStore } from "./canvas-store.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** A point of the window. */
type ClientPoint = { readonly x: number; readonly y: number };

/** What the editor of a card uses of the open vault. */
export type CardEditorServices = {
  readonly linkFiles: LinkFiles;
  readonly images: Pick<NonNullable<EditorOptions["images"]>, "read" | "onRetry">;
  /** Where the canvas is now: what links and embeds start from. */
  readonly path: () => NotePath;
  readonly openLink: (target: string) => void;
};

export type CardWriting = {
  /** The editor on screen; undefined while no card is written in. */
  readonly editor: () => EditorView | undefined;
  /** Has a text card written in from now on, one there is or a new one: the caret at `at`, or at the end of its text. */
  readonly start: (event: WriteEvent, at: ClientPoint | undefined) => void;
  /**
   * Mounts the editor of the card `card`, which is written in, in `host`,
   * with the focus. Returns a function that takes it away; until then what is
   * typed is told to the state machine.
   */
  readonly mount: (host: HTMLElement, card: string, services: CardEditorServices) => () => void;
  /** Has the text of the edge, or the name of the group, `id` written from now on. */
  readonly label: (id: string) => void;
  /** Takes the box in `around` as what the label of `id` is written in, with the focus. Returns a function that ends it, as with `mount`. */
  readonly mountLabel: (around: HTMLElement, id: string) => () => void;
  /** Where the content of `card` was scrolled to when its editor went, for what is shown in its place; undefined but just after that. */
  readonly leftAt: (card: string) => number | undefined;
  /** What is being composed becomes text of the card or the label, before something else is done. */
  readonly settle: () => void;
  /** No more is written; what is being composed is kept too. */
  readonly finish: () => void;
  /**
   * Files moved, of which `tell` tells the state machine: the editor makes
   * the changes to links `linksIn` gives for its text itself, so it stays,
   * with its caret, and a composition goes on.
   */
  readonly filesMoved: (
    linksIn: (text: string) => readonly Replacement[],
    tell: () => void,
  ) => void;
  /** The canvas was moved or zoomed on the screen, and drawn there. */
  readonly moved: () => void;
  /** Whether something is being composed. */
  readonly composing: () => boolean;
  /** Resolves once nothing is being composed. */
  readonly composed: () => Promise<void>;
};

/** The box a label is written in. */
type LabelBox = {
  /** Tells the state machine all that is in it, what is being composed too. */
  readonly tell: () => void;
  /** Resolves once nothing is being composed in it; undefined while nothing is. */
  readonly composition: () => Promise<void> | undefined;
};

type WriteEvent = Extract<Parameters<CanvasStore["send"]>[0], { type: "write" | "addText" }>;

/** Room kept around the caret in the card when it scrolls, in canvas pixels. */
const AIR = 12;

const bodyAround = (host: HTMLElement): HTMLElement | null => host.closest(".canvas-card-body");

export const createCardWriting = (store: CanvasStore): CardWriting => {
  let editor: EditorView | undefined;
  /** What is kept of an editor for the next one in the same card. */
  let last:
    | {
        readonly card: string;
        readonly view: EditorView;
        readonly focused: boolean;
        readonly at?: undefined;
        readonly top: number;
      }
    | undefined;
  /** How the writing that was started last begins. */
  let begin:
    | { readonly card: string; readonly at: ClientPoint | undefined; readonly top: number }
    | undefined;
  /** Where the content of the card was whose editor just went. */
  let left: { readonly card: string; readonly top: number } | undefined;

  let labelBox: LabelBox | undefined;

  /** What the state machine makes of the text now, the editor is about to make of it too (`filesMoved`). */
  let following = false;

  const settle = () => {
    editor?.endComposition();
    labelBox?.tell();
  };
  const finish = () => {
    settle();
    store.send({ type: "finish" });
  };

  const mount: CardWriting["mount"] = (host, card, services) => {
    const written = (state: CanvasState) => (isWrittenIn(state, card) ? state.writing : undefined);
    /** The text the state machine has, as last seen or told: another is a change made elsewhere. */
    let known = written(store.state())?.text ?? "";
    const scale = () => host.getBoundingClientRect().width / host.offsetWidth || 1;

    /** Scrolls the card to the caret at `box`, and the canvas to that part of the card. */
    const reveal = (box: DOMRect) => {
      const body = bodyAround(host);
      const frame = body?.parentElement;
      const node = cardById(store.state().shown, card);
      if (body === null || frame === null || frame === undefined || node === undefined) return;
      const each = scale();
      const inside = body.getBoundingClientRect();
      const above = inside.top - box.top + AIR * each;
      const below = box.bottom - inside.bottom + AIR * each;
      const before = body.scrollTop;
      if (above > 0) body.scrollTop -= above / each;
      else if (below > 0) body.scrollTop += below / each;
      const scrolledBy = body.scrollTop - before;
      store.send({
        type: "reveal",
        rect: {
          x: node.rect.x + frame.clientLeft + (box.left - inside.left) / each,
          y: node.rect.y + frame.clientTop + (box.top - inside.top) / each - scrolledBy,
          width: box.width / each,
          height: box.height / each,
        },
      });
    };

    const options = (): EditorOptions => ({
      linkFiles: services.linkFiles,
      images: { files: services.linkFiles, notePath: services.path(), ...services.images },
      onOpenLink: services.openLink,
      plane: { scale, reveal },
      ...devEditorOptions,
    });

    /** The editor of `text`, told of to the state machine and to dev builds. */
    const show = (text: string, folds?: EditorOptions["folds"]) => {
      const view = mountEditor(
        host,
        text,
        folds === undefined ? options() : { ...options(), folds },
      );
      view.element.setAttribute("aria-label", t(canvasMessages.cardText));
      view.element.setAttribute("role", "textbox");
      view.element.ariaMultiLine = "true";
      const stopTelling = view.onTextChange(() => {
        known = view.text();
        store.send({ type: "typed", text: known });
      });
      const onBlur = () => {
        // The browser says so before it has the focus elsewhere; a callout being folded takes it only for a moment.
        setTimeout(() => {
          if (editor !== view || view.element.contains(document.activeElement)) return;
          // A press on its border or its scrollbar is still one in the card.
          if (document.activeElement === host.closest("[data-card]")) focus(view);
          else finish();
        });
      };
      view.element.addEventListener("blur", onBlur);
      const hideInDev = showInDev(view);
      editor = view;
      return {
        view,
        remove: () => {
          stopTelling();
          view.element.removeEventListener("blur", onBlur);
          hideInDev();
          if (editor === view) editor = undefined;
          view.destroy();
        },
      };
    };
    const focus = (view: EditorView) => {
      // The canvas comes to it by itself, in its own time.
      view.element.focus({ preventScroll: true });
      view.select(view.state().selection);
    };

    const again = last?.card === card ? last : undefined;
    let shown = show(known, again?.view.folds());
    const body = bodyAround(host);
    const { at, top: from } = again ?? (begin?.card === card ? begin : { at: undefined, top: 0 });
    if (body !== null) body.scrollTop = from;
    if (again?.focused !== false) shown.view.element.focus({ preventScroll: true });
    if (again === undefined) {
      shown.view.placeCaretAt(at);
    } else {
      const { folds, state } = again.view;
      shown.view.select(caretNear(folds().note, shown.view.state().note, state().selection.focus));
    }

    /** The text was changed elsewhere: an editor of what it is now takes the place of this one. */
    const showInstead = (text: string) => {
      const { view } = shown;
      const focused = view.element.contains(document.activeElement);
      const { focus: caret } = view.state().selection;
      const folds = view.folds();
      known = text;
      shown.remove();
      shown = show(text, folds);
      if (!focused) return;
      focus(shown.view);
      shown.view.select(caretNear(folds.note, shown.view.state().note, caret));
    };
    const stopWatching = store.subscribe(() => {
      const text = written(store.state())?.text;
      if (text === undefined || text === known) return;
      if (following) known = text;
      else showInstead(text);
    });

    return () => {
      const { view } = shown;
      const top = bodyAround(host)?.scrollTop ?? 0;
      const focused = view.element.contains(document.activeElement);
      // What is composed is typed yet, if the card still is.
      view.endComposition();
      stopWatching();
      last = { card, view, focused, top };
      const now = { card, top };
      left = now;
      // What takes its place is drawn in the same step.
      requestAnimationFrame(() => {
        if (left === now) left = undefined;
      });
      shown.remove();
    };
  };

  const mountLabel: CardWriting["mountLabel"] = (around, id) => {
    const element =
      around.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea") ??
      panic("no box to write a label in");
    const written = () => {
      const { labelling } = store.state();
      return labelling?.id === id ? labelling.text : undefined;
    };
    /** The text the state machine has, as last seen or told. */
    let known = written() ?? "";
    /** The same as the box has it, which writes a line break another way or leaves it out: only another is typed. */
    let untouched = element.value;
    let composition: PromiseWithResolvers<void> | undefined;
    // The styles make it as wide as this.
    const fit = () => (around.dataset["text"] = element.value);
    const tell = () => {
      if (written() === undefined || element.value === untouched) return;
      known = element.value;
      untouched = known;
      store.send({ type: "labelled", text: known });
    };
    const onInput = () => {
      fit();
      // An undo of it goes by words, not by each letter of one on its way.
      if (composition === undefined) tell();
    };
    const onStart = () => (composition ??= Promise.withResolvers());
    const onEnd = () => {
      composition?.resolve();
      composition = undefined;
      onInput();
    };
    const onBlur = () => {
      // The browser says so before it has the focus elsewhere; a window that loses it keeps it here.
      setTimeout(() => {
        if (labelBox === mounted && document.activeElement !== element) finish();
      });
    };
    const listening = new AbortController();
    const { signal } = listening;
    element.addEventListener("input", onInput, { signal });
    element.addEventListener("compositionstart", onStart, { signal });
    element.addEventListener("compositionend", onEnd, { signal });
    element.addEventListener("blur", onBlur, { signal });
    const stopWatching = store.subscribe(() => {
      const text = written();
      if (text === undefined || text === known) return;
      // Changed elsewhere, or undone.
      known = text;
      element.value = text;
      untouched = element.value;
      fit();
    });
    const mounted: LabelBox = { tell, composition: () => composition?.promise };
    labelBox = mounted;
    fit();
    element.focus({ preventScroll: true });
    element.select();
    return () => {
      tell();
      listening.abort();
      stopWatching();
      composition?.resolve();
      if (labelBox === mounted) labelBox = undefined;
    };
  };

  const composed = async (): Promise<void> => {
    for (;;) {
      if (editor?.composing() === true) await editor.settled();
      else if (labelBox?.composition() === undefined) return;
      else await labelBox.composition();
    }
  };

  return {
    editor: () => editor,
    start: (event, at) => {
      const card = event.type === "write" ? event.card : event.card.id;
      settle();
      last = undefined;
      const body = Array.from(document.querySelectorAll<HTMLElement>("[data-card]"))
        .find(({ dataset }) => dataset["card"] === card)
        ?.querySelector(".canvas-card-body");
      begin = { card, at, top: body?.scrollTop ?? 0 };
      store.send(event);
    },
    mount,
    label: (id) => {
      settle();
      store.send({ type: "label", id, time: performance.now() });
    },
    mountLabel,
    leftAt: (card) => (left?.card === card ? left.top : undefined),
    settle,
    finish,
    filesMoved: (linksIn, tell) => {
      following = true;
      tell();
      following = false;
      editor?.replace(linksIn);
    },
    moved: () => editor?.moved(),
    composing: () => editor?.composing() === true || labelBox?.composition() !== undefined,
    composed,
  };
};
