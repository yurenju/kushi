/**
 * The panes (窗格) of the vault open, and the address that follows the one
 * in use (ADR 0025): a store outside React, told of each page the router
 * comes to, so that a change is there at once for whoever asks next.
 */
import type { RegisteredRouter } from "@tanstack/react-router";
import type { View } from "@kushi/core/core/canvas/index.ts";
import {
  arrive,
  type CanvasLeft,
  close,
  type Entry,
  evenOut,
  fits,
  hiddenPanes,
  inUse,
  type Line,
  type NodeId,
  paneAt,
  type PaneItem,
  type PaneLayout,
  panesOf,
  pathsChanged,
  pushed,
  resize,
  sameItem,
  shownIn,
  type Size,
  split,
  splitIn,
  startAt,
  type Steps,
  use as putInUse,
} from "@kushi/core/core/panes/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, localDay } from "@kushi/core/core/tasks/index.ts";
import { pageIndexOf } from "../shell/back-closes.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { entryState, followsPane, keyOf, layoutOf, paneOf } from "./entry-state.ts";
import { addressOf, isOldAddress, itemAt } from "./pane-address.ts";
import type { WindowLayouts } from "./window-layouts.ts";

type Location = RegisteredRouter["latestLocation"];

export type PanesSnapshot = {
  readonly layout: PaneLayout;
  /** The panes there is no room for now, on a computer. */
  readonly hidden: readonly NodeId[];
  /** There is no room for one more. */
  readonly full: boolean;
  /** What the pane in use has comes first, as Kushi starts with several: the others have nothing yet. */
  readonly waiting: boolean;
};

/** The panes, for what changes them; what they are now is `now`. */
export type Panes = {
  readonly now: () => PaneLayout;
  /**
   * Changes the layout, by a function that makes the next of the one there
   * then. The address follows the pane in use. With `focusStays`, what comes
   * on screen by it is not to take the focus; with `byApp`, the panes have
   * what the person had them have, only named or addressed another way.
   */
  readonly change: (
    next: (layout: PaneLayout) => PaneLayout,
    how?: { readonly focusStays?: boolean; readonly byApp?: boolean },
  ) => void;
  /** Kushi moved files: `now` gives where what was at a path is. Wherever one is shown, it goes on. */
  readonly moved: (now: (path: string) => string) => void;
  /** The file at `path` was deleted: what is kept of the panes forgets it. Those there are changed by `change`. */
  readonly deleted: (path: string) => void;
  /** Where the canvas (白板) at `path` was left in the pane `pane`; undefined where there is but one pane, which has it as it was left last in any. */
  readonly canvasPlace: (pane: NodeId, path: string) => View | undefined;
  readonly leftCanvas: (left: CanvasLeft) => void;
  /** What the pane in use has is on screen: the others may follow. */
  readonly firstShown: () => void;
  /** Whether what the pane `id` shows now may take the focus: not in a pane not in use, nor come by a change with `focusStays`. */
  readonly mayTakeFocus: (id: NodeId) => boolean;
  /**
   * Opens `item` in the pane `from`, the one in use when left out or gone,
   * as an entry of the history, whether or not another pane shows it too.
   */
  readonly open: (item: PaneItem, from?: NodeId) => void;
  /**
   * Opens `item` in a pane of its own on the right of `from`, which is no
   * entry of the history. False when there is no room, and nothing was opened.
   */
  readonly openBeside: (item: PaneItem, from?: NodeId) => boolean;
  /** Whether there is room on the right of the pane `from` for one more. */
  readonly hasRoomBeside: (from?: NodeId) => boolean;
  readonly close: (id: NodeId) => void;
  /** Moves the line `line`: what is before it gets `share` of what the two beside it have. */
  readonly moveLine: (line: Line, share: number) => void;
  /** Makes all panes as wide as each other, those hidden too. */
  readonly evenOut: () => void;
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

/** How long the other panes wait for the one in use as Kushi starts, at most, in milliseconds. */
const FIRST_MS = 1000;

/** The panes Kushi starts with, at the entry the router is at. */
export const panesAtStart = (
  router: RegisteredRouter,
  layouts: WindowLayouts,
  today: () => Day,
) => {
  const { state } = router.state.resolvedLocation ?? router.latestLocation;
  return layouts.start({
    address: itemAt(router.state.matches, today),
    pane: paneOf(state),
    of: layoutOf(state),
    entry: keyOf(state),
  });
};

/** The panes at the address the router is at, or as `layouts` kept them. */
export const createPanes = (
  router: RegisteredRouter,
  layouts: WindowLayouts,
  clock: Clock,
): PanesStore => {
  const today = () => localDay(clock.now());
  const entryAt = (location: Location): Entry => ({
    index: pageIndexOf(location),
    item: itemAt(router.state.matches, today),
    pane: paneOf(location.state),
    follows: followsPane(location.state),
  });
  const first = entryAt(router.state.resolvedLocation ?? router.latestLocation);
  /** What the address named last: only another one opens anything. */
  let addressed = first.item;
  const { layout: begun, isKept } = panesAtStart(router, layouts, today);
  let steps: Steps = startAt(begun, first.index);
  let waiting = isKept && panesOf(begun).length > 1;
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
      last.waiting === waiting &&
      last.hidden.length === hidden.length &&
      last.hidden.every((id, index) => id === hidden[index]);
    return same ? last : { layout, hidden, full, waiting };
  };
  let snapshot = lookAgain();
  const tell = () => {
    const next = lookAgain(snapshot);
    if (next === snapshot) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };

  /**
   * Whether the router is on the way to another entry. Its address may be the
   * one there is: a note the pane in use shows, on its way to another pane.
   */
  const onTheWay = (): boolean => {
    const { status, resolvedLocation } = router.state;
    return (
      status === "pending" || keyOf(router.latestLocation.state) !== keyOf(resolvedLocation?.state)
    );
  };

  /** Puts the address right where the pane in use is or shows another thing, with no entry on the history. */
  const follow = () => {
    const pane = inUse(steps.layout);
    const shown = shownIn(pane);
    const isSame = sameItem(shown, addressed);
    if (isSame && !isOldAddress(router.state.matches)) return;
    // That is where the person wants to be. Told again once there.
    if (onTheWay()) return;
    const { href, state } = router.latestLocation;
    const to = addressOf(shown);
    // What has no address of its own, or is not written as one is.
    if (router.buildLocation(to).href === href) return;
    void router.navigate({
      ...to,
      replace: true,
      resetScroll: false,
      state: entryState(pane.id, layouts.id(), !isSame || followsPane(state)),
    });
  };

  /** Names the entry the router is at. */
  const hereNow = () => keyOf(router.latestLocation.state);

  const change: Panes["change"] = (next, how) => {
    const layout = next(steps.layout);
    if (layout === steps.layout) return;
    if (how?.focusStays === true) focusStaysIn = layout;
    if (inUse(layout).id !== inUse(steps.layout).id) waiting = false;
    steps = { ...steps, layout };
    layouts.changed(layout, hereNow(), how?.byApp === true ? "app" : "person");
    tell();
    follow();
  };

  const come = (location: Location) => {
    const entry = entryAt(location);
    const { layout: before } = steps;
    // Loaded again where it is, nothing is opened: another pane may be in use by now.
    if (entry.index !== steps.index || !sameItem(entry.item, addressed)) {
      steps = arrive(steps, entry);
    }
    addressed = entry.item;
    layouts.changed(
      steps.layout,
      keyOf(location.state),
      steps.layout === before || entry.follows ? "app" : "person",
    );
    tell();
  };

  const startOf = (from: NodeId | undefined): NodeId =>
    (from === undefined ? undefined : paneAt(steps.layout, from)?.id) ?? inUse(steps.layout).id;

  const open: Panes["open"] = (item, from) => {
    const id = startOf(from);
    const pane = paneAt(steps.layout, id);
    // There already, there is nothing to open, nor to go back to.
    if (pane !== undefined && sameItem(shownIn(pane), item) && !onTheWay()) {
      change((layout) => putInUse(layout, id));
      return;
    }
    void router.navigate({
      ...addressOf(item),
      state: entryState(id, layouts.id()),
    });
  };

  const besides = (item: PaneItem, from: NodeId | undefined): PaneLayout | undefined =>
    inPhoneLayout() ? undefined : splitIn(steps.layout, startOf(from), item, "row", room());

  return {
    now: () => steps.layout,
    change,
    moved: (now) => {
      layouts.moved(now);
      change((layout) => pathsChanged(layout, now), { byApp: true });
    },
    deleted: layouts.deleted,
    canvasPlace: (pane, path) =>
      panesOf(steps.layout).length === 1 ? undefined : layouts.canvasIn(pane, path),
    leftCanvas: layouts.leftCanvas,
    firstShown: () => {
      waiting = false;
      tell();
    },
    mayTakeFocus: (id) => inUse(steps.layout).id === id && steps.layout !== focusStaysIn,
    open,
    openBeside: (item, from) => {
      const next = besides(item, from);
      if (next === undefined) return false;
      change(() => next);
      return true;
    },
    hasRoomBeside: (from) => besides(NOTHING, from) !== undefined,
    close: (id) => change((layout) => close(layout, id)),
    moveLine: (line, share) =>
      change((layout) => resize(layout, line.at, share, room(), snapshot.hidden)),
    evenOut: () => change(evenOut),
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
      if (status === "idle" && resolvedLocation !== undefined) {
        come(resolvedLocation);
        // As the panes were kept, the address may say nothing of them yet.
        follow();
      }
      const stopWaiting = clock.after(FIRST_MS, () => {
        waiting = false;
        tell();
      });
      const onHidden = () => {
        if (document.visibilityState === "hidden") layouts.leaving();
      };
      window.addEventListener("pagehide", layouts.leaving);
      document.addEventListener("visibilitychange", onHidden);
      return () => {
        for (const stop of stops) stop();
        stopWaiting();
        window.removeEventListener("pagehide", layouts.leaving);
        document.removeEventListener("visibilitychange", onHidden);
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
