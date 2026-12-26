/**
 * Where the person was in each note (「記得位置」): the caret, and what was in
 * sight. Kept by line and column, with what the line said, so that in a text
 * changed since, elsewhere say, the nearest place still there is found.
 */
import { type NotePath, notePathOf } from "../vault/index.ts";
import { isRecord } from "../../lib/record/index.ts";

/** The most notes a place is kept of; past this the one left longest ago goes. */
export const PLACES_LIMIT = 500;

/** A place in a note's text, as an editor has it: the column in UTF-16 units. */
export type TextPosition = { readonly line: number; readonly column: number };

/** A position, and a digest of what its line said. */
type Mark = TextPosition & { readonly said: string };

/** Where a note was left, as it is kept. */
export type NotePlace = {
  readonly caret: Mark;
  /** How far the page was scrolled, for as long as the text was not under its top. */
  readonly scrolled: number;
  /** What was at the top of the page, and how far below that, in pixels; undefined while the note's start was in sight. */
  readonly top?: Mark & { readonly below: number };
};

/** Where a note was left, in the lines it has now. */
export type PlaceNow = {
  readonly caret: TextPosition;
  readonly scrolled: number;
  readonly top?: { readonly position: TextPosition; readonly below: number };
};

/** A short digest (FNV-1a), which tells a line from another without keeping what it says. */
const digest = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

const markAt = ({ line, column }: TextPosition, lines: readonly string[]): Mark => ({
  line,
  column,
  said: digest(lines[line] ?? ""),
});

/** What to keep of `place` in a note of `lines`; undefined for its very start, which is where a note opens anyway. */
export const keptPlace = (
  { caret, scrolled, top }: PlaceNow,
  lines: readonly string[],
): NotePlace | undefined => {
  if (caret.line === 0 && caret.column === 0 && scrolled <= 0 && top === undefined) {
    return undefined;
  }
  return {
    caret: markAt(caret, lines),
    scrolled: Math.max(0, Math.round(scrolled)),
    ...(top === undefined
      ? {}
      : { top: { ...markAt(top.position, lines), below: Math.round(top.below) } }),
  };
};

/** `column` in `text`, or its end, and never inside a character of two units. */
const columnIn = (text: string, column: number): number => {
  const at = Math.min(column, text.length);
  const low = text.charCodeAt(at);
  const high = text.charCodeAt(at - 1);
  const isInside = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return isInside ? at - 1 : at;
};

const BLANK = digest("");

/** The position nearest to `mark` in `lines`: its own line, wherever that went, or else what is where it was. */
const nearest = ({ line, column, said }: Mark, lines: readonly string[]): TextPosition => {
  const says = (at: number) => {
    const text = lines[at];
    return text !== undefined && digest(text) === said;
  };
  const at = Math.min(line, lines.length - 1);
  let found = at;
  // Blank lines are all alike: one elsewhere says nothing of where it was.
  if (!says(at) && said !== BLANK) {
    for (let by = 1; by < lines.length && found === at; by++) {
      found = [at - by, at + by].find(says) ?? at;
    }
  }
  return { line: found, column: columnIn(lines[found] ?? "", column) };
};

/** `place` in the text as it is now, `lines`. */
export const placeIn = (place: NotePlace, lines: readonly string[]): PlaceNow => ({
  caret: nearest(place.caret, lines),
  scrolled: place.scrolled,
  ...(place.top === undefined
    ? {}
    : { top: { position: nearest(place.top, lines), below: place.top.below } }),
});

/** The places kept of a vault's notes, the note left last first. */
export type NotePlaces = readonly (readonly [NotePath, NotePlace])[];

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

const markIn = (value: unknown): Mark | undefined => {
  if (!isRecord(value)) return undefined;
  const { line, column, said } = value;
  return isCount(line) && isCount(column) && typeof said === "string"
    ? { line, column, said }
    : undefined;
};

const placeFrom = (value: unknown): NotePlace | undefined => {
  if (!isRecord(value)) return undefined;
  const caret = markIn(value["caret"]);
  const { scrolled, top } = value;
  if (caret === undefined || !isCount(scrolled)) return undefined;
  const mark = markIn(top);
  const below = isRecord(top) ? top["below"] : undefined;
  return mark !== undefined && typeof below === "number" && Number.isFinite(below)
    ? { caret, scrolled, top: { ...mark, below } }
    : { caret, scrolled };
};

/** What was stored, without what is no place this version understands. */
export const parseNotePlaces = (value: unknown): NotePlaces => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<NotePath>();
  return value
    .flatMap((entry: unknown): NotePlaces => {
      if (!Array.isArray(entry)) return [];
      const parts: readonly unknown[] = entry;
      const [name, kept] = parts;
      const path = typeof name === "string" ? notePathOf(name) : undefined;
      const place = placeFrom(kept);
      if (path === undefined || place === undefined || seen.has(path)) return [];
      seen.add(path);
      return [[path, place]];
    })
    .slice(0, PLACES_LIMIT);
};

export const placeOf = (places: NotePlaces, path: NotePath): NotePlace | undefined =>
  places.find(([at]) => at === path)?.[1];

/** The note at `path` was left at `place`; undefined forgets it. */
export const withPlace = (
  places: NotePlaces,
  path: NotePath,
  place: NotePlace | undefined,
): NotePlaces => {
  const others = places.filter(([at]) => at !== path);
  if (place !== undefined) {
    return [[path, place] as const, ...others].slice(0, PLACES_LIMIT);
  }
  return others.length === places.length ? places : others;
};

/** Kushi moved or renamed files, each from a path to another. */
export const movedPlaces = (
  places: NotePlaces,
  moves: ReadonlyMap<NotePath, NotePath>,
): NotePlaces => {
  if (!places.some(([path]) => moves.has(path))) return places;
  // One that was at a path another moved to is of a file no longer there.
  const goneTo = new Set(moves.values());
  return places.flatMap(([path, place]): NotePlaces => {
    const to = moves.get(path);
    if (to === undefined && goneTo.has(path)) return [];
    return [[to ?? path, place]];
  });
};
