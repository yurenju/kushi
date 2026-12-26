/** What an entry of the history says of the panes (窗格, ADR 0025); in the entry's state, so it outlives a reload. */
import type { HistoryState } from "@tanstack/react-router";
import type { NodeId } from "@kushi/core/core/panes/index.ts";

/** The pane the address of an entry is of. */
const PANE = "kushiPane";
/** An entry's address was only made to follow the pane in use. */
const FOLLOWS = "kushiFollows";

export const entryState = (pane: NodeId, follows = false): HistoryState =>
  Object.assign<HistoryState, object>(
    {},
    { [PANE]: pane, ...(follows ? { [FOLLOWS]: true } : {}) },
  );

export const paneOf = (state: object): NodeId | undefined => {
  const pane: unknown = Reflect.get(state, PANE);
  return typeof pane === "number" ? pane : undefined;
};

/** Whether the entry's address was only made to follow the pane in use. */
export const followsPane = (state: object): boolean => Reflect.get(state, FOLLOWS) === true;

/** Whether the entry is of something opened in a pane. */
export const opensInPane = (state: unknown): boolean =>
  typeof state === "object" && state !== null && paneOf(state) !== undefined && !followsPane(state);
