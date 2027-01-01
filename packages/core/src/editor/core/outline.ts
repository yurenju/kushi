import { outlineAt } from "./foldables.ts";
import { describeLine } from "./line-description.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";
import { readingOf } from "./preview.ts";

/** A heading of a note, in its outline (大綱). */
export type NoteHeading = {
  readonly line: number;
  /** What it says, its marks left out; empty for one that says nothing. */
  readonly title: string;
  /** How deep it is, from 0 for the highest level the note has. */
  readonly depth: number;
};

/** The headings of `note`, in order: what the editor draws as one, so not a `#` in a code block. */
export const headingsOf = (note: NoteText): readonly NoteHeading[] => {
  const found: { readonly line: number; readonly level: number }[] = [];
  for (let line = 0; line < lineCount(note); line++) {
    const outline = outlineAt(note, line);
    if (outline.kind === "heading") found.push({ line, level: outline.level });
  }
  const highest = Math.min(...found.map(({ level }) => level));
  return found.map(({ line, level }) => {
    const text = lineText(note, line);
    const title = readingOf(text, describeLine(text), undefined).reading;
    return { line, title, depth: level - highest };
  });
};

/** The one of `headings` whose section line `line` is in: the last that is not after it. */
export const headingAt = (
  headings: readonly NoteHeading[],
  line: number,
): NoteHeading | undefined => headings.findLast((heading) => heading.line <= line);
