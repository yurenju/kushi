import { canOpen, folderOf, type NotePath } from "../vault/index.ts";
import { type MatchIndex, PATH_FIELD } from "./match-index.ts";
import { type MatchRange, matchRangesOf, NO_RANGES } from "./match-ranges.ts";
import { matchKey } from "../vault/index.ts";
import { searchTermsOf } from "./search-key.ts";
import { type LinkName, type LinkTarget, type VaultFiles } from "./vault-files.ts";

/**
 * One file the link suggestions list, the name it is shown by, and which of
 * their characters hold what was typed. That is the name it matched by, but
 * a note with a title (筆記標題) is always shown by that.
 */
export type LinkSuggestion = {
  readonly target: LinkTarget;
  readonly name: LinkName;
  /** The characters of `name.text` that hold a term typed, each term where it is first. */
  readonly nameMatches: readonly MatchRange[];
  /**
   * The characters of the file's folder (its path up to the last `/`,
   * nothing at the vault's root) that hold a term typed, each term where it is first.
   */
  readonly folderMatches: readonly MatchRange[];
  /**
   * The note's file name without `.md`, to be told after its folder, and
   * where that holds a term: only for one shown by a title of its own that
   * is another. A main note (主筆記) has its folder to be told by.
   */
  readonly fileName?: { readonly text: string; readonly matches: readonly MatchRange[] };
};

/** The file name of a note shown by its own title, when that is another; undefined for any other file. */
export const otherFileNameOf = ({ names }: LinkTarget): string | undefined => {
  const [title, file] = names;
  return title?.source === "noteTitle" && file?.key !== title.key ? file?.text : undefined;
};

/** The most suggestions listed at once. */
export const SUGGESTION_LIMIT = 10;

/**
 * Searches one listing of a vault's files by name: for what is typed after
 * `[[`, and, notes only, in the quick switcher.
 */
export type LinkSearch = {
  /** The files whose names match `query`, best first, at most `SUGGESTION_LIMIT`; for nothing but spaces and punctuation, those modified last. */
  readonly search: (query: string) => readonly LinkSuggestion[];
  /** The files last modified first, for when nothing is typed, at most `SUGGESTION_LIMIT`; nothing in them is marked. */
  readonly recent: (of?: RecentOptions) => readonly LinkSuggestion[];
  /** When each file was last modified as this search ranks by it, those not known left out. */
  readonly times: () => ModifiedTimes;
};

/** When files were last modified, in milliseconds since the epoch. */
export type ModifiedTimes = ReadonlyMap<NotePath, number>;

export type RecentOptions = {
  /** Only what Kushi can open: notes and canvases. */
  readonly only?: "openable";
  /** A file left out: the one written in. */
  readonly except?: NotePath | undefined;
};

/**
 * How well a file matches, best first: its name is just what was typed, its
 * name starts with a term (and holds the rest), its name holds every term, or
 * some terms are only in its folders.
 */
const Tier = { WholeName: 0, NameStart: 1, Name: 2, PathOnly: 3 } as const;
type Tier = (typeof Tier)[keyof typeof Tier];

const tierOf = (whole: boolean, inName: boolean, starts: boolean): Tier =>
  whole ? Tier.WholeName : !inName ? Tier.PathOnly : starts ? Tier.NameStart : Tier.Name;

/** Past every time there is: 2^44 milliseconds is the year 2527. */
const NO_TIME = 2 ** 44;

/**
 * Where a file is listed, lowest first, as two numbers so the files that
 * match need no object each. This is the first: its tier, then when it was
 * last modified, latest first, a time not known last.
 */
const scoreOf = (tier: Tier, modifiedAt: number | undefined): number =>
  tier * 2 * NO_TIME +
  (modifiedAt === undefined
    ? NO_TIME
    : NO_TIME - 1 - Math.max(0, Math.min(modifiedAt, NO_TIME - 1)));

/**
 * The second number, for files the first has equal: the matched name's
 * length, then the file's place in the listing, which is the natural order of
 * file names (with only file names to match by, the name's own natural
 * order). Room for 16 million files.
 */
const tieOf = (length: number, target: number): number =>
  Math.min(length, 0xffff) * 0x100_0000 + target;

/** The best of the matches offered: their files, and the name each matched by. */
type Best = {
  /** Offers the target at `target`, matched by its name at `name`; a lower score is better, then a lower tie. */
  readonly offer: (score: number, tie: number, target: number, name: number) => void;
  readonly list: () => readonly { readonly target: number; readonly name: number }[];
};

const bestOf = (): Best => {
  const best: { score: number; tie: number; target: number; name: number }[] = [];
  return {
    offer: (score, tie, target, name) => {
      const isBefore = (index: number) => {
        const other = best[index];
        if (other === undefined) return true;
        return score === other.score ? tie < other.tie : score < other.score;
      };
      if (best.length === SUGGESTION_LIMIT && !isBefore(SUGGESTION_LIMIT - 1)) return;
      let index = best.length;
      while (index > 0 && isBefore(index - 1)) index--;
      best.splice(index, 0, { score, tie, target, name });
      if (best.length > SUGGESTION_LIMIT) best.pop();
    },
    list: () => best,
  };
};

/**
 * The tier of `name`, a name of a file whose path searches as `pathSearchKey`, when
 * it or the path holds every one of `terms`; undefined when they do not.
 */
const nameTierOf = (
  name: LinkName,
  pathSearchKey: string,
  terms: readonly string[],
): Tier | undefined => {
  let inName = true;
  let starts = false;
  for (const term of terms) {
    const at = name.searchKey.indexOf(term);
    if (at === 0) starts = true;
    if (at !== -1) continue;
    if (!pathSearchKey.includes(term)) return undefined;
    inName = false;
  }
  return tierOf(name.searchKey === terms.join(""), inName, starts);
};

/** Whether a file is better listed by a name of tier `tier` and `length` than by one of `than` and `thanLength`. */
const isBetterName = (tier: Tier, length: number, than: Tier, thanLength: number): boolean =>
  tier === than ? length < thanLength : tier < than;

/**
 * Offers to `best` each of `candidates` that matches every one of `terms`,
 * checked one file at a time, and returns them.
 */
const narrow = (
  targets: readonly LinkTarget[],
  candidates: Iterable<number>,
  terms: readonly string[],
  best: Best,
  listed: Listed,
  timeOf: TimeOf,
): number[] => {
  const matches: number[] = [];
  for (const index of candidates) {
    const target = targets[index];
    if (target === undefined || !listed(index)) continue;
    // Of its names, the one of the best tier, then the shortest.
    let tier: Tier | undefined;
    let length = 0;
    let chosen = 0;
    target.names.forEach((name, nameIndex) => {
      const named = nameTierOf(name, target.pathSearchKey, terms);
      if (named === undefined) return;
      if (tier !== undefined && !isBetterName(named, name.text.length, tier, length)) return;
      tier = named;
      length = name.text.length;
      chosen = nameIndex;
    });
    if (tier === undefined) continue;
    matches.push(index);
    best.offer(scoreOf(tier, timeOf(target)), tieOf(length, index), index, chosen);
  }
  return matches;
};

/** The most terms `scan` tells apart, one bit each. */
const SCAN_TERMS = 30;

/**
 * The same as `narrow` over every file, but searching the listing's index
 * once per term rather than each file's names one by one.
 */
const scan = (
  targets: readonly LinkTarget[],
  index: MatchIndex,
  terms: readonly string[],
  best: Best,
  listed: Listed,
  timeOf: TimeOf,
): number[] => {
  const { text, fieldStarts, fieldTargets, fieldNames, targetFields, nameLengths } = index;
  const fields = fieldStarts.length;
  // Reused from scan to scan, so typing does not leave garbage the size of the vault.
  const { holds, starts } = index.scratch;
  holds.fill(0);
  starts.fill(0);
  /** The files that hold the first term: the only ones that can match. */
  const candidates: number[] = [];
  let lastCandidate = -1;
  terms.forEach((term, termIndex) => {
    const bit = 1 << termIndex;
    let field = 0;
    for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at)) {
      while (field + 1 < fields && (fieldStarts[field + 1] ?? 0) <= at) field++;
      holds[field] = (holds[field] ?? 0) | bit;
      if (at === fieldStarts[field] && fieldNames[field] !== PATH_FIELD) starts[field] = 1;
      const target = fieldTargets[field] ?? 0;
      if (termIndex === 0 && target !== lastCandidate) {
        candidates.push(target);
        lastCandidate = target;
      }
      // The first place a field holds a term is all that counts: go on from the next field.
      at = fieldStarts[field + 1] ?? text.length;
    }
  });
  const all = (2 ** terms.length - 1) >>> 0;
  const whole = terms.join("");
  const matches: number[] = [];
  for (const target of candidates) {
    const file = targets[target];
    if (file === undefined || !listed(target)) continue;
    const first = targetFields[target] ?? 0;
    // A target's path is its last field.
    const path = (targetFields[target + 1] ?? 0) - 1;
    const inPath = holds[path] ?? 0;
    let tier: Tier | undefined;
    let length = 0;
    let chosen = 0;
    for (let field = first; field < path; field++) {
      const inName = holds[field] ?? 0;
      if ((inName | inPath) >>> 0 !== all) continue;
      const start = fieldStarts[field] ?? 0;
      const isWhole =
        (fieldStarts[field + 1] ?? 0) - start - 1 === whole.length && text.startsWith(whole, start);
      const named = tierOf(isWhole, inName >>> 0 === all, starts[field] === 1);
      const nameLength = nameLengths[field] ?? 0;
      if (tier !== undefined && !isBetterName(named, nameLength, tier, length)) continue;
      tier = named;
      length = nameLength;
      chosen = fieldNames[field] ?? 0;
    }
    if (tier === undefined) continue;
    matches.push(target);
    best.offer(scoreOf(tier, timeOf(file)), tieOf(length, target), target, chosen);
  }
  return matches;
};

/** What a search found for a query, kept for the queries typed after it. */
type Searched = {
  readonly key: string;
  /** Every file that matched, in listing order; undefined when every file did. */
  readonly matches: readonly number[] | undefined;
  readonly suggestions: readonly LinkSuggestion[];
};

/** Whether the file at an index of the listing's targets is one the search lists. */
type Listed = (target: number) => boolean;

/** When a file was last modified; undefined when not known. */
type TimeOf = (target: LinkTarget) => number | undefined;

export type LinkSearchOptions = {
  /** What a search lists: every file, or only what Kushi can open (the quick switcher's), or only the others. */
  readonly only?: "openable" | "others";
  /** Times that count rather than those listed: of what Kushi wrote since, or of an open list, to keep its order. They must not change while it is searched. */
  readonly written?: ModifiedTimes;
};

/** Up to how many earlier matches a longer query checks one by one rather than scanning. */
const NARROW_LIMIT = 2_000;

/**
 * A search over `files`. How it finds matches is its own business (ADR
 * 0006): a scan of every file, or, when the query is the last one with
 * more typed after it, of the files that matched the last one. It can
 * become a bigram index without its callers changing.
 */
export const createLinkSearch = (
  files: VaultFiles,
  options: LinkSearchOptions = {},
): LinkSearch => {
  const { targets } = files;
  const { only, written } = options;
  const timeOf: TimeOf =
    written === undefined || written.size === 0
      ? (target) => target.modifiedAt
      : (target) => written.get(target.path) ?? target.modifiedAt;
  const kept =
    only === undefined
      ? undefined
      : targets.map((target) => canOpen(target.path) === (only === "openable"));
  const listed: Listed = kept === undefined ? () => true : (target) => kept[target] === true;
  /** The searches for the queries typed so far, each extending the one before. */
  const typed: Searched[] = [];

  // Only the few files listed are marked, so typing costs no more however big the vault.
  const suggestionsOf = (
    best: readonly { readonly target: number; readonly name: number }[],
    terms: readonly string[],
  ): LinkSuggestion[] =>
    best.flatMap(({ target, name }) => {
      const found = targets[target];
      const first = found?.names[0];
      const linkName = first?.source === "fileName" ? found?.names[name] : first;
      if (found === undefined || linkName === undefined) return [];
      const folder = folderOf(found.path);
      const fileName = otherFileNameOf(found);
      return [
        {
          target: found,
          name: linkName,
          nameMatches: matchRangesOf(linkName.text, terms),
          folderMatches: folder === undefined ? NO_RANGES : matchRangesOf(folder, terms),
          ...(fileName === undefined
            ? {}
            : { fileName: { text: fileName, matches: matchRangesOf(fileName, terms) } }),
        },
      ];
    });

  const recent: LinkSearch["recent"] = ({ only: kind, except } = {}) => {
    const best = bestOf();
    targets.forEach((target, index) => {
      if (!listed(index) || target.path === except) return;
      if (kind === "openable" && !canOpen(target.path)) return;
      best.offer(scoreOf(Tier.WholeName, timeOf(target)), index, index, 0);
    });
    return suggestionsOf(best.list(), []);
  };

  const find = (key: string): Searched => {
    const terms = searchTermsOf(key);
    if (terms.length === 0) {
      return { key, matches: undefined, suggestions: recent() };
    }
    const earlier = typed.at(-1)?.matches;
    const best = bestOf();
    const matches =
      earlier !== undefined && earlier.length <= NARROW_LIMIT
        ? narrow(targets, earlier, terms, best, listed, timeOf)
        : terms.length <= SCAN_TERMS
          ? scan(targets, files.matchIndex, terms, best, listed, timeOf)
          : narrow(targets, targets.keys(), terms, best, listed, timeOf);
    return { key, matches, suggestions: suggestionsOf(best.list(), terms) };
  };

  return {
    search: (query) => {
      const key = matchKey(query);
      // Back to the last query this one extends (or the same one, after a key was deleted).
      while (typed.length > 0 && !key.startsWith(typed.at(-1)?.key ?? "")) typed.pop();
      const last = typed.at(-1);
      if (last?.key === key) return last.suggestions;
      const searched = find(key);
      typed.push(searched);
      return searched.suggestions;
    },
    recent,
    times: () =>
      new Map(
        targets.flatMap((target) => {
          const time = timeOf(target);
          return time === undefined ? [] : [[target.path, time] as const];
        }),
      ),
  };
};
