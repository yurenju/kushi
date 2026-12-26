/**
 * Panes (窗格) and the browser's history: each entry stands for one thing
 * opened in one pane, and going back or forward changes that pane. The
 * address is only of the pane in use, so what the others were at is known
 * from the steps kept here; entries from before the page was loaded again
 * have none, and open what their address names.
 */
import { type NodeId, inUse, paneAt, type PaneLayout, shownIn } from "./layout.ts";
import { openIn } from "./opening.ts";
import type { PaneItem } from "./pane-item.ts";

/** What an entry opened: `after` in place of `before`. */
export type Step = {
  readonly pane: NodeId;
  readonly before: PaneItem;
  readonly after: PaneItem;
};

export type Steps = {
  readonly layout: PaneLayout;
  /** The entry the history is at, by its place in it. */
  readonly index: number;
  /** What each entry opened, by its place, as far as known. */
  readonly steps: ReadonlyMap<number, Step>;
};

/** An entry of the history, as the app comes to it. */
export type Entry = {
  readonly index: number;
  /** What its address names. */
  readonly item: PaneItem;
  /** The pane that is, or is to be, in; the pane may be gone. */
  readonly pane: NodeId | undefined;
  /** Its address was only made to follow the pane in use: it opens nothing. */
  readonly follows: boolean;
};

export const startAt = (layout: PaneLayout, index: number): Steps => ({
  layout,
  index,
  steps: new Map(),
});

/** An entry was made at `index`: what was opened from there on is no longer ahead. */
export const pushed = (steps: Steps, index: number): Steps => ({
  ...steps,
  steps: new Map([...steps.steps].filter(([at]) => at < index)),
});

/** Opens `item` in the pane `id`, or in the one in use when that is gone. */
const openAt = (layout: PaneLayout, id: NodeId | undefined, item: PaneItem): PaneLayout => {
  const pane = id === undefined ? undefined : paneAt(layout, id);
  return openIn(layout, (pane ?? inUse(layout)).id, item);
};

/** Goes the steps between, the panes in them as they were before each, or after. */
const goTo = (from: Steps, entry: Entry): PaneLayout => {
  const back = entry.index < from.index;
  /** The steps to take, the one that ends at the entry last. */
  const taken = back
    ? Array.from({ length: from.index - entry.index }, (_, by) => from.index - by)
    : Array.from({ length: entry.index - from.index }, (_, by) => from.index + 1 + by);
  const known = taken.map((index) => from.steps.get(index));
  const last = known.pop();
  const layout = known.reduce((so, step) => {
    if (step === undefined || paneAt(so, step.pane) === undefined) return so;
    return openIn(so, step.pane, back ? step.before : step.after);
  }, from.layout);
  if (last === undefined) return openAt(layout, entry.pane, entry.item);
  // The address is of that pane: what is there now, renamed since say, is what it names.
  if (entry.pane === last.pane) return openAt(layout, last.pane, entry.item);
  return openAt(layout, last.pane, back ? last.before : last.after);
};

/**
 * The app came to `entry`: opened just now, gone back or forward to, or put
 * in place of the one it was at. What it opens is in the pane that is
 * about, which is in use from then on; a pane closed is not opened again.
 */
export const arrive = (from: Steps, entry: Entry): Steps => {
  const { layout, steps } = from;
  if (entry.index === from.index) {
    return entry.follows ? from : { ...from, layout: openAt(layout, entry.pane, entry.item) };
  }
  if (entry.index < from.index || steps.has(entry.index)) {
    return { ...from, layout: goTo(from, entry), index: entry.index };
  }
  const opened = openAt(layout, entry.pane, entry.item);
  const { id } = inUse(opened);
  const pane = paneAt(layout, id) ?? inUse(layout);
  return {
    layout: opened,
    index: entry.index,
    steps: new Map(steps).set(entry.index, {
      pane: id,
      before: shownIn(pane),
      after: entry.item,
    }),
  };
};
