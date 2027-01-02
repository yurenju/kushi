import { createNameSearch, type MatchRange, searchTermsOf } from "../links/index.ts";
import { commandNames, type CommandName } from "./commands.ts";

/** A command the command palette lists, and which characters of its title hold what was typed. */
export type FoundCommand = {
  readonly command: CommandName;
  readonly titleMatches: readonly MatchRange[];
  /** The first of the others, after the frequent commands: a line goes between them. */
  readonly afterFrequent: boolean;
};

/** How many frequent commands (常用的命令) are listed before the others, with nothing typed. */
const FREQUENT_SHOWN = 5;

/**
 * The commands of `available` (those that can run now) whose titles, as
 * `titleOf` has them in the interface's language, match `query`, by the rules the quick switcher matches notes' names by
 * (`createNameSearch`). Of those that match as well, the ones in `frequent`
 * (`frequentCommands`) come first, in its order, and the registry's order is
 * last. With nothing typed, all of them: the first `FREQUENT_SHOWN` of
 * `frequent`, then the others in the registry's order.
 */
export const findCommands = (
  available: readonly CommandName[],
  query: string,
  titleOf: (command: CommandName) => string,
  frequent: readonly CommandName[] = [],
): readonly FoundCommand[] => {
  const given = new Set(available);
  const first = frequent.filter((command) => given.has(command)).slice(0, FREQUENT_SHOWN);
  const others = commandNames.filter((command) => given.has(command) && !first.includes(command));
  const places = new Map(frequent.map((command, place) => [command, place]));
  const othersStart =
    searchTermsOf(query).length === 0 && first.length > 0 ? first.length : undefined;
  return createNameSearch([...first, ...others], titleOf, {
    tieOf: (command) => places.get(command) ?? frequent.length,
  })
    .search(query)
    .found.map(({ item, matches }, index) => ({
      command: item,
      titleMatches: matches,
      afterFrequent: index === othersStart,
    }));
};
