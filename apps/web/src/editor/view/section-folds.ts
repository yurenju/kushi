import { panic } from "@kushi/core/lib/result/index.ts";
import {
  describeNoteLine,
  foldAround,
  foldablesIn,
  lineText,
  type NoteFolds,
  type NoteText,
  outlineAt,
} from "@kushi/core/editor/core/index.ts";
import { FIGURES_CLASS, LINE_CLASS, lineElementsOf, NOTE_EMBED_CLASS } from "./dom-position.ts";
import { readsAs } from "./render.ts";
import { TASK_TAG_CLASS } from "./task-tags.ts";

/*
 * Headings and list items that fold (收合). Each has a chevron in its line
 * element, before its text, and once folded a 「⋯」 after it. What they hide
 * stays in the page, as `hidden="until-found"`: the browser's find in page
 * still finds it, and tells with `beforematch` before it shows it. Callouts
 * are drawn by render.ts instead: they have an element of their own to fold.
 * So are notes embedded (嵌入), by note-embeds.ts.
 */

/** Folds and unfolds the heading or list item it is in: a chevron beside the text, outside its flow. */
export const FOLD_TOGGLE_CLASS = "kushi-fold-toggle";

/** After the text of a folded heading or list item: 「⋯」, which unfolds it. No part of the text. */
export const FOLD_MORE_CLASS = "kushi-fold-more";

/** Set on the line element of a folded heading or list item. */
export const SECTION_FOLDED_ATTRIBUTE = "data-section-folded";

const HIDDEN = "until-found";

const childOf = (line: Element | undefined, className: string): HTMLElement | undefined =>
  line?.querySelector<HTMLElement>(`:scope > .${className}`) ?? undefined;

/** What is drawn after a line's text and is not text itself: a task's tag, or a folded line's 「⋯」. */
export const AFTER_TEXT = `.${TASK_TAG_CLASS}, .${FOLD_MORE_CLASS}`;

/** Whether anything is drawn after the text of `line`, a line element. */
export const hasAfterText = (line: Element | undefined): boolean =>
  childOf(line, TASK_TAG_CLASS) !== undefined || childOf(line, FOLD_MORE_CLASS) !== undefined;

/** The chevron drawn in each line element that has one: every edit asks all of them. */
const toggles = new WeakMap<Element, HTMLElement>();

/** The line elements with a chevron in each editor. */
const folding = new WeakMap<HTMLElement, Set<HTMLElement>>();

/** The chevron of `line`, a line element, if it folds. */
export const foldToggleOf = (line: Element | undefined): HTMLElement | undefined =>
  line === undefined ? undefined : toggles.get(line);

/** The columns a list item's number takes, for the chevron to stay clear of it. */
const markerLength = (note: NoteText, line: number): number => {
  const outline = outlineAt(note, line);
  return outline.kind === "item" ? outline.numberLength : 0;
};

const createToggle = (note: NoteText, line: number): HTMLElement => {
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = FOLD_TOGGLE_CLASS;
  toggle.contentEditable = "false";
  toggle.ariaLabel = readsAs(describeNoteLine(note, line).spans, lineText(note, line));
  toggle.style.setProperty("--marker-length", String(markerLength(note, line)));
  // Pressing it neither moves the caret nor takes the focus, nor starts a selection.
  toggle.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  return toggle;
};

const createMore = (): HTMLElement => {
  const more = document.createElement("span");
  more.className = FOLD_MORE_CLASS;
  more.contentEditable = "false";
  // The chevron says it already.
  more.ariaHidden = "true";
  return more;
};

/** Puts 「⋯」 after the text of `line` and its task's day, but before what only a checkbox under the pointer has. */
const placeMore = (line: HTMLElement): void => {
  const more = childOf(line, FOLD_MORE_CLASS) ?? createMore();
  const tag = childOf(line, TASK_TAG_CLASS);
  const before = tag?.hasAttribute("data-text") === false ? tag : null;
  if (more.parentElement !== line || more.nextElementSibling !== before) {
    line.insertBefore(more, before);
  }
};

/**
 * How many lines one step hides for the browser to find: each takes it far
 * longer than one it is to forget. In a long note, all of them would have
 * 全部收合 wait for a tenth of a second.
 */
const FINDABLE_AT_ONCE = 100;

/** Has the browser find what is hidden in `root` for good so far, some of it at a time, once what was asked for is on screen. */
const makeFindable = (root: HTMLElement): void => {
  setTimeout(() => {
    const left = root.querySelectorAll(':scope > [hidden=""]');
    for (const element of Array.from(left).slice(0, FINDABLE_AT_ONCE)) {
      element.setAttribute("hidden", HIDDEN);
    }
    if (left.length > FINDABLE_AT_ONCE) makeFindable(root);
  }, 0);
};

/** The editors something is hidden in. */
const hiding = new WeakSet<HTMLElement>();

/** Hides exactly what the folded headings and items hide: each of `root`'s children is one or more whole lines, or the images below one. */
const showHidden = (root: HTMLElement, folds: NoteFolds, hides: boolean): void => {
  if (hides) hiding.add(root);
  else if (!hiding.delete(root)) return;
  let line = 0;
  let isHidden = false;
  let findable = 0;
  for (const child of root.children) {
    // The lines of a note embedded are not this note's: only the one that embeds it.
    const isEmbed = child.classList.contains(NOTE_EMBED_CLASS);
    const count =
      isEmbed || child.classList.contains(LINE_CLASS)
        ? 1
        : child.classList.contains(FIGURES_CLASS)
          ? 0
          : child.getElementsByClassName(LINE_CLASS).length;
    // Images go with the line above them, whose own they are.
    if (count > 0) {
      const around = foldAround(folds, line);
      isHidden = around !== undefined && around.kind !== "callout";
    }
    line += count;
    // Hidden on its own before it came to be in a table, say: what it is in now hides it.
    const inner = isEmbed ? `:scope > .${LINE_CLASS}[hidden]` : `.${LINE_CLASS}[hidden]`;
    for (const shown of child.querySelectorAll(inner)) shown.removeAttribute("hidden");
    if (child.hasAttribute("hidden") === isHidden) continue;
    if (!isHidden) {
      child.removeAttribute("hidden");
      continue;
    }
    findable += 1;
    child.setAttribute("hidden", findable > FINDABLE_AT_ONCE ? "" : HIDDEN);
  }
  if (findable > FINDABLE_AT_ONCE) makeFindable(root);
};

/**
 * Draws the headings and list items of the note `root` draws as `folds` has
 * them: which can fold, which are folded, and what they hide. It touches
 * nothing that stays as it is.
 */
export const showSectionFolds = (root: HTMLElement, folds: NoteFolds): void => {
  if (!folds.sections) return;
  const { note, folded } = folds;
  const lines = lineElementsOf(root);
  const before = folding.get(root) ?? new Set();
  const now = new Set<HTMLElement>();
  let hides = false;
  for (const { kind, from: index } of foldablesIn(folds)) {
    if (kind === "callout" || kind === "embed") continue;
    const line = lines[index] ?? panic(`line ${index} is not drawn`);
    now.add(line);
    before.delete(line);
    const drawn = foldToggleOf(line);
    const toggle = drawn ?? createToggle(note, index);
    if (drawn === undefined) {
      line.prepend(toggle);
      toggles.set(line, toggle);
    }
    const isFolded = folded.has(index);
    hides ||= isFolded;
    if (drawn === undefined || line.hasAttribute(SECTION_FOLDED_ATTRIBUTE) !== isFolded) {
      toggle.ariaExpanded = String(!isFolded);
      line.toggleAttribute(SECTION_FOLDED_ATTRIBUTE, isFolded);
      if (!isFolded) childOf(line, FOLD_MORE_CLASS)?.remove();
    }
    // Its task's day may be new.
    if (isFolded) placeMore(line);
  }
  for (const line of before) {
    foldToggleOf(line)?.remove();
    toggles.delete(line);
    childOf(line, FOLD_MORE_CLASS)?.remove();
    line.removeAttribute(SECTION_FOLDED_ATTRIBUTE);
  }
  folding.set(root, now);
  showHidden(root, folds, hides);
};

const foldControlOf = (target: EventTarget | null): Element | null =>
  target instanceof Element ? target.closest(`.${FOLD_TOGGLE_CLASS}, .${FOLD_MORE_CLASS}`) : null;

/** Whether `target` is what folds or unfolds a heading or list item, and not the text itself. */
export const isFoldControl = (target: EventTarget | null): boolean =>
  foldControlOf(target) !== null;

/** The line of the heading or list item whose chevron or 「⋯」 `target` is; undefined when it is none. */
export const sectionToggledAt = (
  root: HTMLElement,
  target: EventTarget | null,
): number | undefined => {
  const pressed = foldControlOf(target);
  if (pressed === null) return undefined;
  const line = lineElementsOf(root).findIndex((element) => element === pressed.parentElement);
  return line === -1 ? panic("what folds a line is in none") : line;
};

/** The first line in `element`, which the browser is about to show for what it found there. */
export const lineFoundIn = (root: HTMLElement, element: EventTarget | null): number | undefined => {
  if (!(element instanceof Element)) return undefined;
  const line = lineElementsOf(root).findIndex((candidate) => element.contains(candidate));
  return line === -1 ? undefined : line;
};
