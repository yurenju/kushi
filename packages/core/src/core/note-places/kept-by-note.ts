/**
 * What this device keeps of each note of a vault, or of each task: where it
 * was left, what of it is folded. Of the most there is room for, the one left
 * longest ago goes first, and none of it has what a note says.
 */
import type { NotePath } from "../vault/index.ts";

/** The most notes, or tasks, something is kept of; past this the one left longest ago goes. */
export const KEPT_LIMIT = 500;

/** A short digest (FNV-1a), which tells a line from another without keeping what it says. */
export const digest = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) {
    hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  }
  return (hash >>> 0).toString(36);
};

export const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

/** What is kept of each, by its path or id, the one left last first. */
export type Kept<Key extends string, Value> = readonly (readonly [Key, Value])[];

/** What was stored, without what `keyOf` or `valueOf` do not understand. */
export const parseKept = <Key extends string, Value>(
  stored: unknown,
  keyOf: (key: string) => Key | undefined,
  valueOf: (value: unknown) => Value | undefined,
): Kept<Key, Value> => {
  if (!Array.isArray(stored)) return [];
  const seen = new Set<Key>();
  return stored
    .flatMap((entry: unknown): Kept<Key, Value> => {
      if (!Array.isArray(entry)) return [];
      const parts: readonly unknown[] = entry;
      const [name, held] = parts;
      const key = typeof name === "string" ? keyOf(name) : undefined;
      const value = valueOf(held);
      if (key === undefined || value === undefined || seen.has(key)) return [];
      seen.add(key);
      return [[key, value]];
    })
    .slice(0, KEPT_LIMIT);
};

export const keptOf = <Key extends string, Value>(
  kept: Kept<Key, Value>,
  key: Key,
): Value | undefined => kept.find(([at]) => at === key)?.[1];

/** The one at `key` was left with `value`; undefined forgets it. */
export const withKept = <Key extends string, Value>(
  kept: Kept<Key, Value>,
  key: Key,
  value: Value | undefined,
): Kept<Key, Value> => {
  const others = kept.filter(([at]) => at !== key);
  if (value !== undefined) return [[key, value] as const, ...others].slice(0, KEPT_LIMIT);
  return others.length === kept.length ? kept : others;
};

/** Kushi moved or renamed files, each from a path to another. */
export const movedKept = <Value>(
  kept: Kept<NotePath, Value>,
  moves: ReadonlyMap<NotePath, NotePath>,
): Kept<NotePath, Value> => {
  if (!kept.some(([path]) => moves.has(path))) return kept;
  // One that was at a path another moved to is of a file no longer there.
  const goneTo = new Set(moves.values());
  return kept.flatMap(([path, value]): Kept<NotePath, Value> => {
    const to = moves.get(path);
    if (to === undefined && goneTo.has(path)) return [];
    return [[to ?? path, value]];
  });
};
