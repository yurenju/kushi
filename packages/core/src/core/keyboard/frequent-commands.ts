/**
 * 常用的命令 (Frequent Commands): which commands the command palette lists
 * first, from those run from it last. Every operation returns a new list and
 * leaves the one given as it was.
 */
import { type CommandName, isCommandName } from "./commands.ts";

/** The commands run from the command palette, the last run first, a command as often as it ran, at most `RUNS_LIMIT`. */
export type CommandRuns = readonly CommandName[];

/** How many runs count: older ones are forgotten, so the order follows a change of habits. */
const RUNS_LIMIT = 50;

/** `command` was run from the command palette. */
export const ranCommand = (runs: CommandRuns, command: CommandName): CommandRuns =>
  [command, ...runs].slice(0, RUNS_LIMIT);

/** The commands of `runs`, each once: those run more often first, of those run as often the one run last. */
export const frequentCommands = (runs: CommandRuns): readonly CommandName[] => {
  const counts = new Map<CommandName, number>();
  for (const command of runs) counts.set(command, (counts.get(command) ?? 0) + 1);
  // The map has them by their last run, and the sort keeps that order of what is equal.
  return [...counts].toSorted(([, a], [, b]) => b - a).map(([command]) => command);
};

/** The runs stored as `stored` (parsed JSON). What is no command's name is left out; anything other than a list is none. */
export const parseCommandRuns = (stored: unknown): CommandRuns =>
  Array.isArray(stored)
    ? stored
        .flatMap((item: unknown) => (typeof item === "string" && isCommandName(item) ? item : []))
        .slice(0, RUNS_LIMIT)
    : [];
