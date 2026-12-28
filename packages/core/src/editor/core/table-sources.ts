import type { LineChange } from "./edit-intents.ts";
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

/** The sources of `note`, which `change` made of the note of `sources`: what replaces a marked line is marked. */
export const tableSourcesAfter = (
  { lines }: TableSources,
  note: NoteText,
  { from, removed, inserted }: LineChange,
): TableSources => {
  if (lines.size === 0) return { note, lines };
  const now = new Set<number>();
  let isReplaced = false;
  for (const line of lines) {
    if (line < from) now.add(line);
    else if (line >= from + removed) now.add(line + inserted - removed);
    else isReplaced = true;
  }
  if (isReplaced) {
    for (let line = from; line < from + inserted; line++) {
      if (lineText(note, line).trim() !== "") now.add(line);
    }
  }
  return { note, lines: now };
};

/**
 * The tables drawn as tables: all but those switched to their source, and
 * one with the caret on its delimiter row. That row is being typed by hand,
 * and would vanish under the caret.
 */
export const tablesShown = (sources: TableSources, { focus }: Selection): readonly Table[] => {
  const all = tablesOf(sources.note);
  const isShown = (table: Table): boolean =>
    focus.line !== table.from + 1 && !isSourceShown(sources, table);
  // The same array while it is all of them, as nearly always.
  return all.every(isShown) ? all : all.filter(isShown);
};
