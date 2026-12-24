import type { Callout } from "./callouts.ts";
import type { LineChange } from "./edit-intents.ts";
import { calloutOpeningAt, calloutsAround, calloutsOf } from "./note-context.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import {
  comparePositions,
  isCollapsed,
  orderedRange,
  type Position,
  type Selection,
} from "./selection.ts";

/**
 * Which callouts of `note` are folded, by their title lines. Not part of the
 * note or of its undo steps: folding never changes the file, and a note
 * opened again starts from its `-`s and `+`s (`foldsOnOpening`). A line in
 * `folded` that opens no callout for the moment says nothing.
 */
export type NoteFolds = {
  readonly note: NoteText;
  readonly folded: ReadonlySet<number>;
};

const canFold = (callout: Callout | undefined): callout is Callout =>
  callout?.folding !== undefined;

/** The folds of a note just opened: each callout with a `-` is folded. */
export const foldsOnOpening = (note: NoteText): NoteFolds => ({
  note,
  folded: new Set(
    calloutsOf(note)
      .filter(({ folding }) => folding === "folded")
      .map(({ from }) => from),
  ),
});

/** Folds or unfolds the callout with its title on line `title`; one without `-` or `+` stays as it is. */
export const toggleFold = (folds: NoteFolds, title: number): NoteFolds => {
  if (!canFold(calloutOpeningAt(folds.note, title))) return folds;
  const folded = new Set(folds.folded);
  if (!folded.delete(title)) folded.add(title);
  return { ...folds, folded };
};

/** The outermost folded callout that hides line `line`; a folded callout does not hide its own title. */
export const foldedCalloutAround = (
  { note, folded }: NoteFolds,
  line: number,
): Callout | undefined =>
  folded.size === 0
    ? undefined
    : calloutsAround(note, line).find(({ from }) => from < line && folded.has(from));

/** Whether folded content is hidden anywhere between `start` and `end`, in document order. */
export const hiddenBetween = (folds: NoteFolds, start: Position, end: Position): boolean => {
  for (let line = start.line; line <= end.line; line++) {
    if (foldedCalloutAround(folds, line) !== undefined) return true;
  }
  return false;
};

/**
 * Whether `selection` needs the content of `callout` to be shown: a caret in
 * it, or a selection with an end in it. A selection that takes in all of the
 * content, as Select All does, does not.
 */
export const reachesInto = (
  note: NoteText,
  { from, to }: Callout,
  selection: Selection,
): boolean => {
  const { start, end } = orderedRange(selection);
  const isIn = ({ line }: Position): boolean => from < line && line <= to;
  if (isIn(start)) return true;
  const contentEnd = { line: to, column: lineText(note, to).length };
  return !isCollapsed(selection) && isIn(end) && comparePositions(end, contentEnd) !== 0;
};

/** `folds` with every callout unfolded that hides an end of `selection` (see `reachesInto`). */
export const unfoldFor = (folds: NoteFolds, selection: Selection): NoteFolds => {
  if (folds.folded.size === 0) return folds;
  const { start, end } = orderedRange(selection);
  const reached = [start, end]
    .flatMap(({ line }) => calloutsAround(folds.note, line))
    .filter(({ from }) => folds.folded.has(from))
    .filter((callout) => reachesInto(folds.note, callout, selection))
    .map(({ from }) => from);
  if (reached.length === 0) return folds;
  return {
    ...folds,
    folded: new Set([...folds.folded].filter((title) => !reached.includes(title))),
  };
};

/** `folds` with every callout unfolded that hides anything `selection` takes in. */
export const unfoldAllIn = (folds: NoteFolds, selection: Selection): NoteFolds => {
  const { start, end } = orderedRange(selection);
  const isOutside = (title: number): boolean => {
    const callout = calloutOpeningAt(folds.note, title);
    return callout === undefined || callout.to < start.line || callout.from >= end.line;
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
 * The folds of `note`, which `change` made of the note of `folds` (without
 * it, whatever differs between the two did). A callout outside the change
 * stays as it was, also while the lines around it make it no callout (a
 * code block opened above and not closed yet). One inside it is matched to one that was there: with the
 * same lines, then with the same title line, then, when as many lines went as
 * came, at the same place. Any other is new and starts unfolded, whatever it
 * is written with: a `-` typed or synced in folds nothing in an open note.
 */
export const foldsAfter = (
  folds: NoteFolds,
  note: NoteText,
  change: LineChange = changeBetween(folds.note, note),
): NoteFolds => {
  if (folds.folded.size === 0) return { note, folded: folds.folded };
  const { from, removed, inserted } = change;
  const shift = inserted - removed;
  const folded = new Set<number>();
  const keep = (before: number, after: number) => {
    if (folds.folded.has(before) && canFold(calloutOpeningAt(note, after))) folded.add(after);
  };
  for (const title of folds.folded) {
    if (title < from) folded.add(title);
    else if (title >= from + removed) folded.add(title + shift);
  }

  const inRange = (all: NoteText, length: number): Callout[] =>
    calloutsOf(all).filter(
      (callout) => canFold(callout) && from <= callout.from && callout.from < from + length,
    );
  let olds = inRange(folds.note, removed);
  let news = inRange(note, inserted);
  const matchBy = (isSame: (before: Callout, after: Callout) => boolean) => {
    news = news.filter((after) => {
      const before = olds.find((candidate) => isSame(candidate, after));
      if (before === undefined) return true;
      olds = olds.filter((candidate) => candidate !== before);
      keep(before.from, after.from);
      return false;
    });
  };
  const linesOf = (all: NoteText, callout: Callout): string =>
    all.lines
      .slice(callout.from, callout.to + 1)
      .map(({ text }) => text)
      .join("\n");
  matchBy((before, after) => linesOf(folds.note, before) === linesOf(note, after));
  matchBy((before, after) => lineText(folds.note, before.from) === lineText(note, after.from));
  if (shift === 0) matchBy((before, after) => before.from === after.from);
  return { note, folded };
};
