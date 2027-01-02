import { type MatchRange, matchRangesOf } from "./match-ranges.ts";
import { searchKey, searchTermsOf } from "./search-key.ts";

/** Something found by its name, and which characters of the name, and of its place, hold what was typed. */
export type NamedFound<Item> = {
  readonly item: Item;
  readonly matches: readonly MatchRange[];
  readonly placeMatches: readonly MatchRange[];
};

export type NameSearch<Item> = {
  /** The best of what matches `query`, and how much matches in all. */
  readonly search: (query: string) => {
    readonly found: readonly NamedFound<Item>[];
    readonly total: number;
  };
};

/**
 * Finds things by their names alone, by the rules the quick switcher
 * matches notes' names by: each term typed is somewhere in the name,
 * whatever its width or case; names that start with a term first, then
 * what `tieOf` has lower, then shorter names, then the order of `items`.
 * With nothing typed, all of them in that last order. A term may be in what `placeOf` says of where the
 * thing is instead, as in a note's folders; those come last, and with
 * `inName` one term at least has to be in the name. What `rankOf` has lower
 * comes before all of that. At most `limit` are given. For a few thousand
 * names; a vault's files have `createLinkSearch`.
 */
export const createNameSearch = <Item>(
  items: readonly Item[],
  nameOf: (item: Item) => string,
  {
    limit = Infinity,
    placeOf = () => "",
    inName = false,
    rankOf = () => 0,
    tieOf = () => 0,
  }: {
    readonly limit?: number;
    readonly placeOf?: (item: Item) => string;
    readonly inName?: boolean;
    readonly rankOf?: (item: Item) => number;
    readonly tieOf?: (item: Item) => number;
  } = {},
): NameSearch<Item> => {
  const named = items.map((item) => {
    const name = nameOf(item);
    const place = placeOf(item);
    const keys = { key: searchKey(name), placeKey: searchKey(place) };
    return { item, name, place, rank: rankOf(item), tie: tieOf(item), ...keys };
  });
  return {
    search: (query) => {
      const terms = searchTermsOf(query);
      const matching = named
        .flatMap((each) => {
          const places = terms.map((term) => each.key.indexOf(term));
          if (!places.includes(-1)) return [{ ...each, tier: places.includes(0) ? 0 : 1 }];
          if (inName && places.every((at) => at === -1)) return [];
          const inEither = terms.every(
            (term) => each.key.includes(term) || each.placeKey.includes(term),
          );
          return inEither ? [{ ...each, tier: 2 }] : [];
        })
        // The sort keeps the order of what is equal.
        .toSorted(
          (a, b) =>
            a.rank - b.rank ||
            (terms.length === 0
              ? 0
              : a.tier - b.tier || a.tie - b.tie || a.name.length - b.name.length),
        );
      return {
        // Only what is given is marked, which costs more than finding it.
        found: matching.slice(0, limit).map(({ item, name, place }) => ({
          item,
          matches: matchRangesOf(name, terms),
          placeMatches: matchRangesOf(place, terms),
        })),
        total: matching.length,
      };
    },
  };
};
