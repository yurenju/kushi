/** The folds (收合) of a note between one time it is open and the next: what is kept of them, and how it opens with that. */
import {
  foldedIn,
  type FoldTitle,
  type KeptFolds,
  keptFolds,
} from "../../core/note-places/index.ts";
import { foldablesIn, foldsOnOpening, foldTitle, type NoteFolds, withSections } from "./folds.ts";
import type { NoteText } from "./note-text.ts";

/** The headings, list items and embedded notes among what folds: a callout is not kept, its `-` or `+` says how it opens. */
const titlesOf = (folds: NoteFolds, isOne: (line: number) => boolean): FoldTitle[] =>
  foldablesIn(folds).flatMap(({ kind, from }) =>
    kind !== "callout" && isOne(from)
      ? [{ kind, line: from, text: foldTitle(folds.note, from) }]
      : [],
  );

/** What to keep of `folds`, for the next time the note is open. */
export const keptFoldsOf = (folds: NoteFolds): KeptFolds =>
  folds.folded.size === 0 ? [] : keptFolds(titlesOf(folds, (line) => folds.folded.has(line)));

/** The folds `note` opens with where `kept` was kept of it: headings, list items and embedded notes as they were, callouts as they are written. */
export const openWithFolds = (note: NoteText, kept: KeptFolds | undefined): NoteFolds => {
  const folds = withSections(foldsOnOpening(note));
  if (kept === undefined || kept.length === 0) return folds;
  const lines = foldedIn(
    kept,
    titlesOf(folds, () => true),
  );
  return { ...folds, folded: new Set([...folds.folded, ...lines]) };
};
