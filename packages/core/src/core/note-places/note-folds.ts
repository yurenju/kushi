/**
 * Which headings, list items and embedded notes (嵌入) of each note, and of each task's
 * description, were folded (收合) when it was left. Kept by line, with a
 * digest of what each said, so that in a text changed since they are found
 * wherever they went.
 */
import { type NotePath, notePathOf } from "../vault/index.ts";
import { digest, isCount, type Kept, parseKept } from "./kept-by-note.ts";

/** A heading, a list item or a note embedded that folds: the line it is on, and what it says without its marks. */
export type FoldTitle = {
  readonly kind: "heading" | "item" | "embed";
  readonly line: number;
  readonly text: string;
};

/** What was folded, as it is kept: each one's line, and a digest of what it is and says. */
export type KeptFolds = readonly (readonly [line: number, said: string])[];

const saidBy = ({ kind, text }: FoldTitle): string => digest(`${kind} ${text}`);

/** What to keep of a note where `folded` are folded. */
export const keptFolds = (folded: readonly FoldTitle[]): KeptFolds =>
  folded.map((title) => [title.line, saidBy(title)]);

/**
 * The lines of those of `all`, everything that folds in the text now, that
 * were folded: where they were, or else the nearest that says the same, each
 * for one of them. One not there any more is folded nowhere: what is at its
 * line now is another.
 */
export const foldedIn = (kept: KeptFolds, all: readonly FoldTitle[]): readonly number[] => {
  const bySaid = Map.groupBy(all, saidBy);
  const found = new Set<number>();
  const moved = kept.filter(([line, said]) => {
    const isThere = bySaid.get(said)?.some((title) => title.line === line) === true;
    if (isThere) found.add(line);
    return !isThere;
  });
  for (const [line, said] of moved) {
    let nearest: number | undefined;
    for (const title of bySaid.get(said) ?? []) {
      // Those that say nothing are all alike: one elsewhere is not this one.
      if (title.text === "" || found.has(title.line)) continue;
      const isNearer =
        nearest === undefined || Math.abs(title.line - line) < Math.abs(nearest - line);
      if (isNearer) nearest = title.line;
    }
    if (nearest !== undefined) found.add(nearest);
  }
  return [...found].toSorted((a, b) => a - b);
};

export const sameFolds = (one: KeptFolds, other: KeptFolds): boolean =>
  one.length === other.length &&
  one.every(([line, said], index) => {
    const [otherLine, otherSaid] = other[index] ?? [];
    return line === otherLine && said === otherSaid;
  });

const foldsFrom = (value: unknown): KeptFolds | undefined => {
  if (!Array.isArray(value)) return undefined;
  const folds = value.flatMap((entry: unknown): KeptFolds => {
    if (!Array.isArray(entry)) return [];
    const parts: readonly unknown[] = entry;
    const [line, said] = parts;
    return isCount(line) && typeof said === "string" ? [[line, said]] : [];
  });
  return folds.length === 0 ? undefined : folds;
};

/** What was stored of the notes, without what this version does not understand. */
export const parseNoteFolds = (stored: unknown): Kept<NotePath, KeptFolds> =>
  parseKept(stored, notePathOf, foldsFrom);

/** What was stored of the tasks' descriptions, by the task's id, without what this version does not understand. */
export const parseTaskFolds = (stored: unknown): Kept<string, KeptFolds> =>
  parseKept(stored, (id) => id, foldsFrom);
