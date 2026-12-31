import { type Line, lineCount, type NoteText } from "./note-text.ts";
import { calloutsOf, noteContextOf } from "./note-context.ts";
import { noteEmbedAt } from "./note-embeds.ts";
import { type LineOutline, outlineOf } from "./line-description.ts";

/**
 * What a note has that folds (收合), leaving its line `from`: a callout
 * written with a `-` or `+`, a heading with what is under it, or a list item
 * with the deeper ones right under it. Lines after `from` to `to`, both
 * included, are what is hidden; one with none, or none but blank lines, does
 * not fold. So does a note embedded (嵌入), on its one line: what it hides is
 * no line of this note. Any two of them are apart, or one is in what the other hides.
 */
export type Foldable = {
  readonly kind: "callout" | "heading" | "item" | "embed";
  readonly from: number;
  readonly to: number;
  /** The innermost one it is in. */
  readonly outer: Foldable | undefined;
};

/** Those of a note, in order, and for each line the innermost it is in, its own line included. */
type Foldables = {
  readonly all: readonly Foldable[];
  readonly at: readonly (Foldable | undefined)[];
};

type Range = Omit<Foldable, "outer">;

/** A heading or an item whose end is yet to come. */
type Open = {
  readonly kind: "heading" | "item";
  readonly level: number;
  readonly from: number;
  /** Whether there is anything under it to fold. */
  folds: boolean;
};

/** An edit makes new lines only where it was made: what the others are is not read from their text again. */
const outlines = new WeakMap<Line, { readonly unit: number; readonly outline: LineOutline }>();

/** What line `line` is to the lines under it; "other" in a code block or the frontmatter. */
export const outlineAt = (note: NoteText, line: number): LineOutline => {
  const { blocks, indentUnit: unit } = noteContextOf(note);
  const at = note.lines[line];
  if (at === undefined || blocks[line] !== undefined) return { kind: "other" };
  const cached = outlines.get(at);
  if (cached?.unit === unit) return cached.outline;
  const outline = outlineOf(at.text, unit);
  outlines.set(at, { unit, outline });
  return outline;
};

const sectionsOf = (note: NoteText): Range[] => {
  const found: Range[] = [];
  let headings: Open[] = [];
  let items: Open[] = [];
  /** The last line of the list the open items are in. */
  let listEnd = 0;
  /** Those of `open` that go on, after the others end at `to`. */
  const end = (open: Open[], to: number, goesOn: (one: Open) => boolean): Open[] =>
    open.filter((one) => {
      if (goesOn(one)) return true;
      if (one.folds) found.push({ kind: one.kind, from: one.from, to });
      return false;
    });
  const count = lineCount(note);
  for (let line = 0; line < count; line++) {
    const outline = outlineAt(note, line);
    if (outline.kind === "blank") continue;
    if (outline.kind === "item" || outline.kind === "continuation") {
      const { kind, level } = outline;
      items = end(items, listEnd, (item) =>
        kind === "item" ? item.level < level : item.level <= level,
      );
      for (const item of items) if (item.level < level) item.folds = true;
      if (outline.kind === "item") items.push({ kind: "item", level, from: line, folds: false });
      listEnd = line;
    } else {
      items = end(items, listEnd, () => false);
    }
    if (outline.kind === "heading") {
      const { level } = outline;
      headings = end(headings, line - 1, (heading) => heading.level < level);
    }
    for (const heading of headings) heading.folds = true;
    if (outline.kind === "heading") {
      headings.push({ kind: "heading", level: outline.level, from: line, folds: false });
    }
  }
  end(items, listEnd, () => false);
  end(headings, count - 1, () => false);
  return found;
};

const scanFoldables = (note: NoteText): Foldables => {
  const callouts = calloutsOf(note)
    .filter(({ folding }) => folding !== undefined)
    .map(({ from, to }): Range => ({ kind: "callout", from, to }));
  const embeds = note.lines.flatMap((_, line): Range[] => {
    const embed = noteEmbedAt(note, line);
    // One that names no note is of this one, which is never in itself.
    return embed === undefined || embed.target === ""
      ? []
      : [{ kind: "embed", from: line, to: line }];
  });
  const ranges = [...sectionsOf(note), ...callouts, ...embeds].toSorted((a, b) => a.from - b.from);
  const all: Foldable[] = [];
  const at: (Foldable | undefined)[] = [];
  let next = 0;
  let innermost: Foldable | undefined;
  for (let line = 0; line < lineCount(note); line++) {
    while (innermost !== undefined && innermost.to < line) innermost = innermost.outer;
    const range = ranges[next];
    if (range?.from === line) {
      innermost = { ...range, outer: innermost };
      all.push(innermost);
      next += 1;
    }
    at.push(innermost);
  }
  return { all, at };
};

/** Notes are immutable, so what each one has is worked out once and kept while it lives. */
const known = new WeakMap<NoteText, Foldables>();

const allOf = (note: NoteText): Foldables => {
  const cached = known.get(note);
  if (cached !== undefined) return cached;
  const foldables = scanFoldables(note);
  known.set(note, foldables);
  return foldables;
};

/** Everything of `note` that folds, in order. */
export const foldablesOf = (note: NoteText): readonly Foldable[] => allOf(note).all;

/** The innermost that line `line` is in, as its first line or in what it hides. */
export const foldableAround = (note: NoteText, line: number): Foldable | undefined =>
  allOf(note).at[line];
