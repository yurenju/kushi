/** Opening things in panes (窗格), where some can be in one pane at a time only. */
import { isCanvas, parseNotePath } from "../vault/index.ts";
import { unreachable } from "../../lib/result/index.ts";
import {
  inUse,
  type NodeId,
  open,
  type Pane,
  paneAt,
  type PaneLayout,
  panesOf,
  show,
  shownIn,
  use,
} from "./layout.ts";
import type { PaneItem } from "./pane-item.ts";

const isCanvasAt = (raw: string): boolean => {
  const path = parseNotePath(raw);
  return path._tag === "Ok" && isCanvas(path.value);
};

/**
 * What `item` can be in one pane of at a time, by name; undefined for what
 * can be in several. The one place that says so: a kind of thing that can be
 * shown by several panes at once is let go of here, and all else follows.
 */
const aloneAs = (item: PaneItem): string | undefined => {
  switch (item.kind) {
    case "file":
      // A drag onto a canvas (白板) knows only one of them.
      return isCanvasAt(item.path) ? "canvas" : `file:${item.path}`;
    case "day":
      return `day:${item.day}`;
    case "tasks":
    case "settings":
    case "activity":
      return item.kind;
    case "folder":
    case "start":
    case "notFound":
      return undefined;
    default:
      return unreachable(item);
  }
};

/** Whether 向右分割 can have `item` in a second pane: not what is on the way to something, a folder's address say. */
export const mayBeTwice = (item: PaneItem): boolean =>
  aloneAs(item) === undefined &&
  item.kind !== "folder" &&
  item.kind !== "start" &&
  item.kind !== "notFound";

/** The pane `item` has to open in, as it, or the one of its kind there can be, is there already; undefined when any will do. */
export const heldBy = (layout: PaneLayout, item: PaneItem): Pane | undefined => {
  const name = aloneAs(item);
  if (name === undefined) return undefined;
  return panesOf(layout).find((pane) => aloneAs(shownIn(pane)) === name);
};

/** Opens `item` in the pane `id`, or in the one that has it already, which is in use from now on. */
export const openIn = (layout: PaneLayout, id: NodeId, item: PaneItem): PaneLayout =>
  paneAt(layout, id) === undefined ? layout : open(layout, heldBy(layout, item)?.id ?? id, item);

/**
 * What the pane `id` shows became `item`, a day its note say: that is in its
 * place, and the pane in use stays. Open in another pane already, it stays
 * there alone, in use if this one was, and this one has nothing chosen.
 */
export const turnInto = (layout: PaneLayout, id: NodeId, item: PaneItem): PaneLayout => {
  const held = heldBy(layout, item);
  if (held === undefined || held.id === id) return show(layout, id, item);
  const left = show(layout, id, { kind: "start" });
  return inUse(layout).id === id ? use(left, held.id) : left;
};
