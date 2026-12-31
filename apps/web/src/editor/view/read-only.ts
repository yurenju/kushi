import {
  changeBetween,
  foldsOnOpening,
  type LineRange,
  noteBody,
  type NoteFolds,
  parseNote,
  sectionLines,
  topLines,
  wholeNote,
} from "@kushi/core/editor/core/index.ts";
import {
  attachEmbedImages,
  type EmbedImages,
  FIGURE_FAILED_CLASS,
  type ImageSource,
} from "./embed-images.ts";
import { lineElementsOf } from "./dom-position.ts";
import {
  CALLOUT_TOGGLE_CLASS,
  CODE_COPY_CLASS,
  renderChange,
  renderNote,
  showFolds,
  TABLE_TOGGLE_CLASS,
  taskMarkAt,
} from "./render.ts";
import { attachTablePins } from "./table-pins.ts";

/** What to draw of a note's text; without either, all of it. */
export type ShownPart = {
  /** The section a subpath (`#heading`, `#^block`) names; all of a note that has no such section. */
  readonly section?: string | undefined;
  /** Not its frontmatter. */
  readonly bodyOnly?: boolean;
  /** Its callouts are open, those the note folds too. */
  readonly unfolded?: boolean;
  /** Only the first lines, about as many as this, where there is room for no more. */
  readonly lines?: number | undefined;
};

/**
 * The number of the line whose box `target` is, in a text drawn from its
 * start (`ReadOnlyNote`); undefined when it is no box. It says nothing of
 * the text itself: `taskBoxOf` does.
 */
export const boxLineAt = (target: EventTarget | null): number | undefined => {
  const box = taskMarkAt(target);
  const root = box?.closest<HTMLElement>(".kushi-editor-text") ?? undefined;
  if (box === null || root === undefined) return undefined;
  const line = lineElementsOf(root).findIndex((element) => element.contains(box));
  return line === -1 ? undefined : line;
};

export type ReadOnlyNote = {
  /** Draws `text`, a note's, in place of what was drawn; an image drawn before and still there stays. */
  readonly show: (text: string, part?: ShownPart) => void;
  /** Draws lines `range` of the note of `folds`: only those that are not drawn already. */
  readonly draw: (folds: NoteFolds, range: LineRange) => void;
  /** Fills in the images it embeds, those it embeds later too, from `images`. */
  readonly showImages: (images: ImageSource) => void;
  /** Reads again the images that could not be shown, if there are any. */
  readonly retryImages: () => void;
  /** Lets go of the images, and of the tables it draws. */
  readonly destroy: () => void;
};

/**
 * A note in `root` as the editor shows it, only to be read: no caret, no
 * editing, and links, boxes and callouts that do nothing when pressed. A
 * task line is drawn without its task's day, which only the editor looks up.
 */
export const readOnlyNote = (root: HTMLElement): ReadOnlyNote => {
  root.classList.add("kushi-editor-text");
  let source: ImageSource | undefined;
  let images: EmbedImages | undefined;
  const pins = attachTablePins(root);
  const showImages = (from: ImageSource) => {
    images?.destroy();
    source = from;
    images = attachEmbedImages(root, from);
  };
  let drawn: { readonly note: NoteFolds["note"]; readonly range: LineRange } | undefined;
  const draw = (folds: NoteFolds, range: LineRange) => {
    const { note } = folds;
    if (drawn === undefined) renderNote(root, note, range);
    else {
      const parts = { before: drawn.range, now: range };
      renderChange(root, note, changeBetween(drawn.note, note), undefined, undefined, parts);
    }
    drawn = { note, range };
    showFolds(root, folds, range);
    const buttons = root.querySelectorAll(`.${CODE_COPY_CLASS}, .${TABLE_TOGGLE_CLASS}`);
    for (const button of buttons) button.remove();
    for (const toggle of root.querySelectorAll<HTMLButtonElement>(`.${CALLOUT_TOGGLE_CLASS}`)) {
      toggle.disabled = true;
    }
    pins.follow(lineElementsOf(root));
    images?.sync();
  };
  return {
    draw,
    show: (text, { section, bodyOnly = false, unfolded = false, lines } = {}) => {
      const note = parseNote(text.replace(/^\uFEFF/, ""));
      const folds = unfolded
        ? { note, folded: new Set<number>(), sections: false }
        : foldsOnOpening(note);
      const named = section === undefined ? undefined : sectionLines(note, section);
      const all = named ?? (bodyOnly ? noteBody(note) : wholeNote(note));
      draw(folds, lines === undefined ? all : topLines(folds, all, lines));
    },
    showImages,
    retryImages: () => {
      if (source !== undefined && root.querySelector(`.${FIGURE_FAILED_CLASS}`) !== null) {
        showImages(source);
      }
    },
    destroy: () => {
      pins.destroy();
      images?.destroy();
      images = undefined;
    },
  };
};
