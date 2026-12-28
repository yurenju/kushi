import type { LineChange } from "./edit-intents.ts";
import { quoteMarksEnd } from "./line-description.ts";
import { tablesOf } from "./note-context.ts";
import { lineText, type NoteText } from "./note-text.ts";
import type { Selection } from "./selection.ts";
import type { Table } from "./tables.ts";

/**
 * Which tables of `note` were switched to their source, by the lines they
 * were on. Not part of the note or of its undo steps: a note opened again
 * shows every table as one. The lines stay marked while an edit leaves them
 * no table for the moment, so that the source goes on being source.
 */
export type TableSources = { readonly note: NoteText; readonly lines: ReadonlySet<number> };

/** The sources of a note just opened: none. */
export const noTableSources = (note: NoteText): TableSources => ({ note, lines: new Set() });

/** Whether `table`, of the note of `sources`, was switched to its source. */
export const isSourceShown = ({ lines }: TableSources, { from, to }: Table): boolean => {
  if (lines.size === 0) return false;
  for (let line = from; line <= to; line++) if (lines.has(line)) return true;
  return false;
};

/** Switches `table` to its source, or back. */
export const toggleTableSource = (sources: TableSources, table: Table): TableSources => {
  const lines = new Set(sources.lines);
  const toSource = !isSourceShown(sources, table);
  for (let line = table.from; line <= table.to; line++) {
    if (toSource) lines.add(line);
    else lines.delete(line);
  }
  return { ...sources, lines };
};

const tablesIn = (note: NoteText, from: number, count: number): readonly Table[] =>
  tablesOf(note).filter((table) => table.from < from + count && from <= table.to);

/**
 * The sources of `note`, which `change` made of the note of `sources`: what
 * replaces a marked line is marked. A change over several tables, as one from
 * outside can be, marks those that were: by their order, or by their header
 * where there are more or fewer of them now.
 */
export const tableSourcesAfter = (
  sources: TableSources,
  note: NoteText,
  { from, removed, inserted }: LineChange,
): TableSources => {
  const { lines } = sources;
  if (lines.size === 0) return { note, lines };
  const now = new Set<number>();
  let isReplaced = false;
  for (const line of lines) {
    if (line < from) now.add(line);
    else if (line >= from + removed) now.add(line + inserted - removed);
    else isReplaced = true;
  }
  const before = tablesIn(sources.note, from, removed);
  const after = tablesIn(note, from, inserted);
  if (isReplaced && (before.length > 1 || after.length > 1)) {
    const headers = new Set(
      before
        .filter((table) => isSourceShown(sources, table))
        .map((table) => lineText(sources.note, table.from)),
    );
    for (const [index, table] of after.entries()) {
      const same = before.length === after.length ? before[index] : undefined;
      const wasSource =
        same === undefined ? headers.has(lineText(note, table.from)) : isSourceShown(sources, same);
      if (wasSource) for (let line = table.from; line <= table.to; line++) now.add(line);
    }
  } else if (isReplaced) {
    for (let line = from; line < from + inserted; line++) {
      const text = lineText(note, line);
      if (text.slice(quoteMarksEnd(text)).trim() !== "") now.add(line);
    }
  }
  return { note, lines: now };
};

/**
 * The tables drawn as tables: all but those switched to their source, and
 * one with the caret, or all of the selection, on its delimiter row. That row is being typed by hand,
 * and would vanish under the caret.
 */
export const tablesShown = (
  sources: TableSources,
  { anchor, focus }: Selection,
): readonly Table[] => {
  const all = tablesOf(sources.note);
  const isShown = (table: Table): boolean =>
    (focus.line !== table.from + 1 || anchor.line !== focus.line) && !isSourceShown(sources, table);
  // The same array while it is all of them, as nearly always.
  return all.every(isShown) ? all : all.filter(isShown);
};
