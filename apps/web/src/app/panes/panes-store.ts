/**
 * The panes (窗格) of the vault open, and the address that follows the one
 * in use (ADR 0025): a store outside React, told of each page the router
 * comes to, so that a change is there at once for whoever asks next.
 */
import type { HistoryState, RegisteredRouter } from "@tanstack/react-router";
import {
  arrive,
  close,
  type Entry,
  fits,
  heldBy,
  hiddenPanes,
  inUse,
  type Line,
  type NodeId,
  onePane,
  paneAt,
  type PaneItem,
  type PaneLayout,
  pushed,
  resize,
  sameItem,
  shownIn,
  type Size,
  split,
  splitIn,
  startAt,
  type Steps,
  use,
} from "@kushi/core/core/panes/index.ts";
import { pageIndexOf } from "../shell/back-closes.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { addressOf, itemAt } from "./pane-address.ts";

/** The pane the address of a history entry is of; in the entry's state, so it outlives a reload. */
const PANE = "kushiPane";
/** An entry's address was only made to follow the pane in use. */
const FOLLOWS = "kushiFollows";

/** What an entry of the history says of the panes. */
export const entryState = (pane: NodeId, follows = false): HistoryState =>
  Object.assign<HistoryState, object>(
    {},
    { [PANE]: pane, ...(follows ? { [FOLLOWS]: true } : {}) },
  );

const paneOf = (state: object): NodeId | undefined => {
  const pane: unknown = Reflect.get(state, PANE);
  return typeof pane === "number" ? pane : undefined;
};

type Location = RegisteredRouter["latestLocation"];

export type PanesSnapshot = {
  readonly layout: PaneLayout;
  /** The panes there is no room for now, on a computer. */
  readonly hidden: readonly NodeId[];
  /** There is no room for one more. */
  readonly full: boolean;
};

/** The panes, for what changes them; what they are now is `now`. */
export type Panes = {
  readonly now: () => PaneLayout;
  /**
   * Changes the layout, by a function that makes the next of the one there
   * then. The address follows the pane in use. With `focusStays`, what comes
   * on screen by it is not to take the focus.
   */
  readonly change: (
    next: (layout: PaneLayout) => PaneLayout,
    how?: { readonly focusStays: boolean },
  ) => void;
  /** Whether what the pane `id` shows now may take the focus: not in a pane not in use, nor come by a change with `focusStays`. */
  readonly mayTakeFocus: (id: NodeId) => boolean;
  /**
   * Opens `item` in the pane `from`, the one in use when left out or gone,
   * as an entry of the history. Shown by another pane already, that one is
   * in use, and the history is as it was.
   */
  readonly open: (item: PaneItem, from?: NodeId) => void;
  /**
   * Opens `item` in a pane of its own on the right of `from`, which is no
   * entry of the history; or as `open` does, where it is open already.
   * False when there is no room, and nothing was opened.
   */
  readonly openBeside: (item: PaneItem, from?: NodeId) => boolean;
  /** Whether there is room on the right of the pane `from` for one more. */
  readonly hasRoomBeside: (from?: NodeId) => boolean;
  readonly close: (id: NodeId) => void;
  /** Moves the line `line`: what is before it gets `share` of what the two beside it have. */
  readonly moveLine: (line: Line, share: number) => void;
};

export type PanesStore = Panes & {
  readonly getSnapshot: () => PanesSnapshot;
  readonly subscribe: (onChange: () => void) => () => void;
  /** Goes along with the router from now on. Returns a function that stops it. */
  readonly connect: () => () => void;
  /** The element the panes are in: its size is the room there is for them. Returns a function that lets go of it. */
  readonly laidOutIn: (element: HTMLElement) => () => void;
};

/** An address that opens nothing new, for the room there is to be asked for. */
const NOTHING: PaneItem = { kind: "start" };

/** The panes at the address the router is at. */
export const createPanes = (router: RegisteredRouter): PanesStore => {
  const entryAt = (location: Location): Entry => ({
    index: pageIndexOf(location),
    item: itemAt(router.state.matches),
    pane: paneOf(location.state),
    follows: Reflect.get(location.state, FOLLOWS) === true,
  });
  const first = entryAt(router.state.resolvedLocation ?? router.latestLocation);
  /** What the address named last: only another one opens anything. */
  let addressed = first.item;
  let steps: Steps = startAt(onePane(first.item), first.index);
  let area: HTMLElement | undefined;
  /** The layout last changed to with `focusStays`. */
  let focusStaysIn: PaneLayout | undefined;
  const listeners = new Set<() => void>();

  const room = (): Size =>
    area === undefined
      ? { width: innerWidth, height: innerHeight }
      : { width: area.clientWidth, height: area.clientHeight };

  const lookAgain = (last?: PanesSnapshot): PanesSnapshot => {
    const { layout } = steps;
    const within = room();
    // A list page over the panes leaves them no size: they are as they were.
    const covered = last !== undefined && within.width === 0;
    const hidden = covered
      ? last.hidden.filter((id) => id !== inUse(layout).id && paneAt(layout, id) !== undefined)
      : hiddenPanes(layout, within);
    const full = covered
      ? last.full
      : !fits(split(layout, inUse(layout).id, NOTHING, "row"), within);
    const same =
      last?.layout === layout &&
      last.full === full &&
      last.hidden.length === hidden.length &&
      last.hidden.every((id, index) => id === hidden[index]);
    return same ? last : { layout, hidden, full };
  };
  let snapshot = lookAgain();
  const tell = () => {
    const next = lookAgain(snapshot);
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  /** Puts the address right where the pane in use is or shows another thing, with no entry on the history. */
  const follow = () => {
    const pane = inUse(steps.layout);
    const shown = shownIn(pane);
    if (sameItem(shown, addressed)) return;
    // On the way to another page already: that is where the person wants to be. Told again once there.
    const { status, resolvedLocation } = router.state;
    const { href } = router.latestLocation;
    if (status === "pending" || href !== resolvedLocation?.href) return;
    const to = addressOf(shown);
    // What has no address of its own, or is not written as one is.
    if (router.buildLocation(to).href === href) return;
    void router.navigate({
      ...to,
      replace: true,
      resetScroll: false,
      state: entryState(pane.id, true),
    });
  };

  const change: Panes["change"] = (next, how) => {
    const layout = next(steps.layout);
    if (layout === steps.layout) return;
    if (how?.focusStays === true) focusStaysIn = layout;
    steps = { ...steps, layout };
    tell();
    follow();
  };

  const come = (location: Location) => {
    const entry = entryAt(location);
    // Loaded again where it is, nothing is opened: another pane may be in use by now.
    if (entry.index !== steps.index || !sameItem(entry.item, addressed)) {
      steps = arrive(steps, entry);
    }
    addressed = entry.item;
    tell();
  };

  const startOf = (from: NodeId | undefined): NodeId =>
    (from === undefined ? undefined : paneAt(steps.layout, from)?.id) ?? inUse(steps.layout).id;

  const open: Panes["open"] = (item, from) => {
    const held = heldBy(steps.layout, item);
    if (held !== undefined && held !== inUse(steps.layout) && sameItem(shownIn(held), item)) {
      change((layout) => use(layout, held.id));
      return;
    }
    void router.navigate({
      ...addressOf(item),
      state: entryState(held?.id ?? startOf(from)),
    });
  };

  const besides = (item: PaneItem, from: NodeId | undefined): PaneLayout | undefined =>
    inPhoneLayout() ? undefined : splitIn(steps.layout, startOf(from), item, "row", room());

  return {
    now: () => steps.layout,
    change,
    mayTakeFocus: (id) => inUse(steps.layout).id === id && steps.layout !== focusStaysIn,
    open,
    openBeside: (item, from) => {
      if (heldBy(steps.layout, item) !== undefined) {
        open(item, from);
        return true;
      }
      const next = besides(item, from);
      if (next === undefined) return false;
      change(() => next);
      return true;
    },
    hasRoomBeside: (from) => besides(NOTHING, from) !== undefined,
    close: (id) => change((layout) => close(layout, id)),
    moveLine: (line, share) =>
      change((layout) => resize(layout, line.at, share, room(), snapshot.hidden)),
    getSnapshot: () => snapshot,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    connect: () => {
      const stops = [
        router.history.subscribe(({ location, action }) => {
          if (action.type === "PUSH") steps = pushed(steps, pageIndexOf(location));
        }),
        router.subscribe("onLoad", ({ toLocation }) => come(toLocation)),
        // Come to already, unless it was before this listened: between the first render and now.
        router.subscribe("onResolved", ({ toLocation }) => {
          come(toLocation);
          follow();
        }),
      ];
      const { status, resolvedLocation } = router.state;
      if (status === "idle" && resolvedLocation !== undefined) come(resolvedLocation);
      return () => {
        for (const stop of stops) stop();
      };
    },
    laidOutIn: (element) => {
      area = element;
      tell();
      const resized = new ResizeObserver(tell);
      resized.observe(element);
      return () => {
        resized.disconnect();
        area = undefined;
      };
    },
  };
};
