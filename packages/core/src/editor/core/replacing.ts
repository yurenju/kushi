import type { Edit, EditorState, LineChange } from "./edit-intents.ts";
import { type History, rewriteHistory } from "./history.ts";
import { type Replacement, withReplacements } from "./link-rewrite.ts";
import { type Line, type NoteText, serializeNoteText } from "./note-text.ts";
import type { Position } from "./selection.ts";

/**
 * Where `position` is once `replacements` are made: after a range on its
 * line, moved by how much the ranges before it grew or shrank; inside a
 * range, at the end of its new text; anywhere else, where it was.
 */
const shifted = (position: Position, replacements: readonly Replacement[]): Position => {
  let moved = 0;
  for (const { line, from, to, text } of replacements) {
    if (line !== position.line || position.column <= from) continue;
    moved +=
      position.column >= to ? text.length - (to - from) : from + text.length - position.column;
  }
  return { line: position.line, column: position.column + moved };
};

/**
 * Makes `replacements` (none overlapping, none spanning lines, in the
 * note's terms) in `state`, the selection moving with the text around it,
 * as an edit made from outside the editor, such as links a move rewrote.
 */
export const replaceRanges = (state: EditorState, replacements: readonly Replacement[]): Edit => {
  const ordered = replacements.toSorted((a, b) => a.line - b.line || a.from - b.from);
  const { lines } = withReplacements(state.note, ordered);
  const first = ordered[0]?.line ?? state.selection.focus.line;
  const last = ordered.at(-1)?.line ?? first - 1;
  const touched = last - first + 1;
  const { anchor, focus } = state.selection;
  return {
    state: {
      note: { lines },
      selection: { anchor: shifted(anchor, ordered), focus: shifted(focus, ordered) },
    },
    change: { from: first, removed: touched, inserted: touched },
  };
};

/** What replaces what in a note of the text given: within single lines, and in none that has nothing to replace by itself. */
export type ReplacementsFor = (text: string) => readonly Replacement[];

/**
 * `change`, of a step from `before` to `after`, no line of which came or
 * went since, wide enough for the lines around it that differ now: the same
 * link is one in one of the two and code in the other.
 */
const widened = (
  { from, removed, inserted }: LineChange,
  before: NoteText,
  after: NoteText,
): LineChange => {
  const differs = (was: number, is: number) => before.lines[was]?.text !== after.lines[is]?.text;
  let start = 0;
  while (start < from && !differs(start, start)) start += 1;
  let same = 0;
  const below = before.lines.length - from - removed;
  while (same < below && !differs(before.lines.length - 1 - same, after.lines.length - 1 - same)) {
    same += 1;
  }
  const more = from - start + below - same;
  return { from: start, removed: removed + more, inserted: inserted + more };
};

/**
 * `history` with the replacements `replacementsFor` gives for each text it
 * goes back or forward to made there: undoing an edit does not undo them.
 */
export const replaceInHistory = (history: History, replacementsFor: ReplacementsFor): History => {
  // Most notes have no link to what moved: known from each line once, not from every text.
  const mayChange = new Map<string, boolean>();
  const lineMayChange = ({ text }: Line) => {
    const known = mayChange.get(text);
    if (known !== undefined) return known;
    // By itself, neither the text above nor how far it is indented makes it code; in a table, `\\|` is `|`.
    const alone = text.trimStart();
    const may = [alone, alone.replaceAll("\\|", "|")].some(
      (each) => replacementsFor(each).length > 0,
    );
    mayChange.set(text, may);
    return may;
  };
  const notes = new Map<NoteText, readonly Replacement[]>();
  const inNote = (note: NoteText) => {
    const known = notes.get(note);
    if (known !== undefined) return known;
    const replacements = note.lines.some(lineMayChange)
      ? replacementsFor(serializeNoteText(note))
      : [];
    notes.set(note, replacements);
    return replacements;
  };
  // A line is the same one in every state it is in, as it was before.
  const rewritten = new Map<Line, Map<string, Line>>();
  const sharedLine = (was: Line, now: Line): Line => {
    if (was.text === now.text) return was;
    const known = rewritten.get(was) ?? new Map<string, Line>();
    rewritten.set(was, known);
    const line = known.get(now.text) ?? now;
    known.set(now.text, line);
    return line;
  };
  const made = new Map<NoteText, NoteText>();
  return rewriteHistory(history, {
    state: (state) => {
      const replacements = inNote(state.note);
      if (replacements.length === 0) return state;
      const { note, selection } = replaceRanges(state, replacements).state;
      const known = made.get(state.note) ?? {
        lines: note.lines.map((line, index) => sharedLine(state.note.lines[index] ?? line, line)),
      };
      made.set(state.note, known);
      return { note: known, selection };
    },
    change: ({ change }, before, after) => widened(change, before, after),
  });
};
