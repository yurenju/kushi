import type { LineChange } from "./edit-intents.ts";
import { type Foldable, foldableAround, foldablesOf, outlineAt } from "./foldables.ts";
import { calloutsOf } from "./note-context.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import {
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";

/**
 * What of `note` is folded (收合), by the lines that stay. Not part of the
 * note or of its undo steps: folding never changes the file. Callouts of a
 * note opened again start from its `-`s and `+`s (`foldsOnOpening`). A line in
 * `folded` that nothing folds on for the moment says nothing.
 */
export type NoteFolds = {
  readonly note: NoteText;
  readonly folded: ReadonlySet<number>;
  /** Whether its headings, its list items and the notes it embeds (嵌入) fold too, not only its callouts. */
  readonly sections: boolean;
};

/** The folds of a note just opened: each callout with a `-` is folded, and only callouts fold. */
export const foldsOnOpening = (note: NoteText): NoteFolds => ({
  note,
  folded: new Set(
    calloutsOf(note)
      .filter(({ folding }) => folding === "folded")
      .map(({ from }) => from),
  ),
  sections: false,
});

/** `folds` where the note's headings, list items and embedded notes fold too. */
export const withSections = (folds: NoteFolds): NoteFolds => ({ ...folds, sections: true });

const canFold = ({ sections }: NoteFolds, { kind }: Foldable): boolean =>
  sections || kind === "callout";

/** All that folds in the note of `folds`, in order. */
export const foldablesIn = (folds: NoteFolds): readonly Foldable[] =>
  foldablesOf(folds.note).filter((foldable) => canFold(folds, foldable));

/** What line `line` is in that folds, as its first line or in what it hides, innermost first. */
const foldablesAround = (folds: NoteFolds, line: number): Foldable[] => {
  const around: Foldable[] = [];
  for (let at = foldableAround(folds.note, line); at !== undefined; at = at.outer) {
    if (canFold(folds, at)) around.push(at);
  }
  return around;
};

/** What folds leaving line `line`, if anything does. */
export const foldableOn = (folds: NoteFolds, line: number): Foldable | undefined => {
  const foldable = foldableAround(folds.note, line);
  return foldable?.from === line && canFold(folds, foldable) ? foldable : undefined;
};

/** Folds or unfolds what line `title` is the first line of; where nothing folds it stays as it is. */
export const toggleFold = (folds: NoteFolds, title: number): NoteFolds => {
  if (foldableOn(folds, title) === undefined) return folds;
  const folded = new Set(folds.folded);
  if (!folded.delete(title)) folded.add(title);
  return { ...folds, folded };
};

/** `folds` with every heading folded, those inside others too. */
export const foldHeadings = (folds: NoteFolds): NoteFolds => {
  const headings = foldablesIn(folds).filter(({ kind }) => kind === "heading");
  return { ...folds, folded: new Set([...folds.folded, ...headings.map(({ from }) => from)]) };
};

/** `folds` with every heading and list item unfolded, and the rest as it is. */
export const unfoldSections = (folds: NoteFolds): NoteFolds => ({
  ...folds,
  folded: new Set(
    [...folds.folded].filter((title) => {
      const kind = foldableOn(folds, title)?.kind;
      return kind === "callout" || kind === "embed";
    }),
  ),
});

/** The innermost list item or heading that line `line` is or is in, or the note embedded on it, of those that fold. */
export const sectionOf = (folds: NoteFolds, line: number): Foldable | undefined =>
  folds.sections ? foldablesAround(folds, line).find(({ kind }) => kind !== "callout") : undefined;

/** The outermost folded one that hides line `line`; none hides its own first line. */
export const foldAround = (folds: NoteFolds, line: number): Foldable | undefined => {
  if (folds.folded.size === 0) return undefined;
  let outermost: Foldable | undefined;
  for (let at = foldableAround(folds.note, line); at !== undefined; at = at.outer) {
    if (at.from < line && folds.folded.has(at.from) && canFold(folds, at)) outermost = at;
  }
  return outermost;
};

/** Whether folded content is hidden anywhere between `start` and `end`, in document order. */
export const hiddenBetween = (folds: NoteFolds, start: Position, end: Position): boolean => {
  for (let line = start.line; line <= end.line; line++) {
    if (foldAround(folds, line) !== undefined) return true;
  }
  return false;
};

/**
 * Whether `selection` needs what `foldable` hides to be shown: a caret in
 * it, or a selection with an end in it. A selection that takes in all of the
 * content, as Select All does, does not.
 */
export const reachesInto = (
  note: NoteText,
  { from, to }: Foldable,
  selection: Selection,
): boolean => {
  const { start, end } = orderedRange(selection);
  const isIn = ({ line }: Position): boolean => from < line && line <= to;
  if (isIn(start)) return true;
  const contentEnd = { line: to, column: lineText(note, to).length };
  return !isCollapsed(selection) && isIn(end) && comparePositions(end, contentEnd) !== 0;
};

/** `folds` with everything unfolded that hides an end of `selection` (see `reachesInto`). */
export const unfoldFor = (folds: NoteFolds, selection: Selection): NoteFolds => {
  if (folds.folded.size === 0) return folds;
  const { start, end } = orderedRange(selection);
  const reached = [start, end]
    .flatMap(({ line }) => foldablesAround(folds, line))
    .filter(({ from }) => folds.folded.has(from))
    .filter((foldable) => reachesInto(folds.note, foldable, selection))
    .map(({ from }) => from);
  if (reached.length === 0) return folds;
  return {
    ...folds,
    folded: new Set([...folds.folded].filter((title) => !reached.includes(title))),
  };
};

/** `folds` with everything unfolded that hides anything `selection` takes in. */
export const unfoldAllIn = (folds: NoteFolds, selection: Selection): NoteFolds => {
  const { start, end } = orderedRange(selection);
  const isOutside = (title: number): boolean => {
    const foldable = foldableOn(folds, title);
    return (
      foldable === undefined ||
      foldable.kind === "embed" ||
      foldable.to < start.line ||
      foldable.from >= end.line
    );
  };
  const folded = [...folds.folded].filter(isOutside);
  return folded.length === folds.folded.size ? folds : { ...folds, folded: new Set(folded) };
};

/** The lines that differ between two notes, as one change: all but what they start and end with alike. */
export const changeBetween = (before: NoteText, after: NoteText): LineChange => {
  const shorter = Math.min(lineCount(before), lineCount(after));
  let from = 0;
  while (from < shorter && lineText(before, from) === lineText(after, from)) from++;
  let same = 0;
  while (
    same < shorter - from &&
    lineText(before, lineCount(before) - 1 - same) === lineText(after, lineCount(after) - 1 - same)
  ) {
    same++;
  }
  return {
    from,
    removed: lineCount(before) - same - from,
    inserted: lineCount(after) - same - from,
  };
};

/**
 * The text of the heading or list item on line `line`, without its marks:
 * the same once it is a level deeper, numbered otherwise or ticked. Of
 * another line, all of it.
 */
export const foldTitle = (note: NoteText, line: number): string => {
  const outline = outlineAt(note, line);
  const text = lineText(note, line);
  return "textFrom" in outline ? text.slice(outline.textFrom).trim() : text;
};

/** The first line with text that `foldable` hides: there always is one, but for a note embedded. */
const firstHidden = (note: NoteText, { from, to }: Foldable): string | undefined =>
  note.lines.slice(from + 1, to + 1).find(({ text }) => text.trim() !== "")?.text;

/**
 * The folds of `note`, which `change` made of the note of `folds` (without
 * it, whatever differs between the two did). What starts outside the change
 * stays as it was, also while the lines around it make it plain text (a code
 * block opened above and not closed yet); but a heading or an item with
 * nothing left to fold is folded no more. One that starts inside it is
 * matched to one that was there: with the same lines, then with the same
 * first line, then with the same text on that, then, when as many lines went
 * as came, at the same place, then over the same first line of text (another
 * device renamed it, and changed lines elsewhere too). Any other is new and starts unfolded, whatever
 * it is written with: a `-` typed or synced in folds nothing in an open note.
 */
export const foldsAfter = (
  folds: NoteFolds,
  note: NoteText,
  change: LineChange = changeBetween(folds.note, note),
): NoteFolds => {
  if (folds.folded.size === 0) return { ...folds, note };
  const { from, removed, inserted } = change;
  const shift = inserted - removed;
  const folded = new Set<number>();
  const now: NoteFolds = { ...folds, note, folded };
  const stays = (title: number): boolean => {
    if (foldableOn(now, title) !== undefined) return true;
    const { kind } = outlineAt(note, title);
    return kind !== "heading" && kind !== "item";
  };
  for (const title of folds.folded) {
    if (title >= from && title < from + removed) continue;
    const at = title < from ? title : title + shift;
    if (stays(at)) folded.add(at);
  }

  const inRange = (all: NoteFolds, length: number): Foldable[] =>
    foldablesIn(all).filter((foldable) => from <= foldable.from && foldable.from < from + length);
  let olds = inRange(folds, removed);
  let news = olds.length === 0 ? [] : inRange(now, inserted);
  const matchBy = (isSame: (before: Foldable, after: Foldable) => boolean) => {
    news = news.filter((after) => {
      const before = olds.find(
        (candidate) => candidate.kind === after.kind && isSame(candidate, after),
      );
      if (before === undefined) return true;
      olds = olds.filter((candidate) => candidate !== before);
      if (folds.folded.has(before.from)) folded.add(after.from);
      return false;
    });
  };
  const linesOf = (all: NoteText, foldable: Foldable): string =>
    all.lines
      .slice(foldable.from, foldable.to + 1)
      .map(({ text }) => text)
      .join("\n");
  matchBy((before, after) => linesOf(folds.note, before) === linesOf(note, after));
  matchBy((before, after) => lineText(folds.note, before.from) === lineText(note, after.from));
  matchBy((before, after) => foldTitle(folds.note, before.from) === foldTitle(note, after.from));
  if (shift === 0) matchBy((before, after) => before.from === after.from);
  const isStillThere = ({ from: title }: Foldable): boolean =>
    note.lines
      .slice(from, from + inserted)
      .some(({ text }) => text === lineText(folds.note, title));
  // Not when its line only lost what was under it, to a line put between, say.
  olds = olds.filter((before) => !isStillThere(before));
  matchBy(
    (before, after) =>
      before.kind !== "embed" && firstHidden(folds.note, before) === firstHidden(note, after),
  );
  return now;
};
