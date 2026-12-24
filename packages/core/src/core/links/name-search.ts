import { type MatchRange, matchRangesOf } from "./match-ranges.ts";
import { searchKey, searchTermsOf } from "./search-key.ts";

/** Something found by its name, and which characters of the name hold what was typed. */
export type NamedFound<Item> = { readonly item: Item; readonly matches: readonly MatchRange[] };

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
 * shorter names, then the order of `items`. With nothing typed, all of
 * them in that order. At most `limit` are given. For a few thousand names;
 * a vault's files have `createLinkSearch`.
 */
export const createNameSearch = <Item>(
  items: readonly Item[],
  nameOf: (item: Item) => string,
  limit = Infinity,
): NameSearch<Item> => {
  const named = items.map((item) => {
    const name = nameOf(item);
    return { item, name, key: searchKey(name) };
  });
  return {
    search: (query) => {
      const terms = searchTermsOf(query);
      const matching = named
        .flatMap((each) => {
          const places = terms.map((term) => each.key.indexOf(term));
          return places.includes(-1) ? [] : [{ ...each, tier: places.includes(0) ? 0 : 1 }];
        })
        // The sort keeps the order of what is equal.
        .toSorted((a, b) =>
          terms.length === 0 ? 0 : a.tier - b.tier || a.name.length - b.name.length,
        );
      return {
        // Only what is given is marked, which costs more than finding it.
        found: matching
          .slice(0, limit)
          .map(({ item, name }) => ({ item, matches: matchRangesOf(name, terms) })),
        total: matching.length,
      };
    },
  };
};
