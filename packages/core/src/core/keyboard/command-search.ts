import { createNameSearch, type MatchRange } from "../links/index.ts";
import { commandNames, type CommandName } from "./commands.ts";

/** A command the command palette lists, and which characters of its title hold what was typed. */
export type FoundCommand = {
  readonly command: CommandName;
  readonly titleMatches: readonly MatchRange[];
};

/**
 * The commands of `available` (those that can run now) whose titles, as
 * `titleOf` has them in the interface's language, match `query`, by the rules the quick switcher matches notes' names by
 * (`createNameSearch`), the registry's order last. With nothing typed, all
 * of them in the registry's order.
 */
export const findCommands = (
  available: readonly CommandName[],
  query: string,
  titleOf: (command: CommandName) => string,
): readonly FoundCommand[] => {
  const given = new Set(available);
  const listed = commandNames.filter((command) => given.has(command));
  return createNameSearch(listed, titleOf)
    .search(query)
    .found.map(({ item, matches }) => ({ command: item, titleMatches: matches }));
};
