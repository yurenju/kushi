/** What an entry of the history says of the panes (窗格, ADR 0025); in the entry's state, so it outlives a reload. */
import type { HistoryLocation, HistoryState } from "@tanstack/react-router";
import type { NodeId } from "@kushi/core/core/panes/index.ts";

/** The pane the address of an entry is of. */
const PANE = "kushiPane";
/** The panes that is one of, as a window keeps them (window-layouts.ts). */
const LAYOUT = "kushiLayout";
/** An entry's address was only made to follow the pane in use. */
const FOLLOWS = "kushiFollows";

export const entryState = (pane: NodeId, layout: string, follows = false): HistoryState =>
  Object.assign<HistoryState, object>(
    {},
    { [PANE]: pane, [LAYOUT]: layout, ...(follows ? { [FOLLOWS]: true } : {}) },
  );

/** Which panes the entry is of, as a window named them. */
export const layoutOf = (state: object): string | undefined => {
  const layout: unknown = Reflect.get(state, LAYOUT);
  return typeof layout === "string" ? layout : undefined;
};

export const paneOf = (state: object): NodeId | undefined => {
  const pane: unknown = Reflect.get(state, PANE);
  return typeof pane === "number" ? pane : undefined;
};

/** Whether the entry's address was only made to follow the pane in use. */
export const followsPane = (state: object): boolean => Reflect.get(state, FOLLOWS) === true;

/** Whether the entry is of something opened in a pane. */
export const opensInPane = (state: unknown): boolean =>
  typeof state === "object" && state !== null && paneOf(state) !== undefined && !followsPane(state);

/** What tells an entry from any other, one put in its place too. */
export const keyOf = (state: HistoryLocation["state"] | undefined): string | undefined =>
  // oxlint-disable-next-line eslint/no-underscore-dangle -- the name is the router's.
  state?.__TSR_key;
