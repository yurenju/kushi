/** Panes (窗格) in the room there is for them: how large each is, and which are hidden when it is too little for all. */
import {
  type Direction,
  evenOut,
  joined,
  type LayoutNode,
  type NodeId,
  type PaneLayout,
  panesOf,
  type Part,
  split,
  wholeOf,
} from "./layout.ts";
import type { PaneItem } from "./pane-item.ts";

/** In CSS pixels. */
export type Size = { readonly width: number; readonly height: number };

/** The least a pane is shown at (docs/design-system.md). */
export const LEAST_PANE: Size = { width: 320, height: 240 };

const along = (size: Size, direction: Direction): number =>
  direction === "row" ? size.width : size.height;

/** The least `node` takes, with each of its panes at its least. */
const leastOf = (node: LayoutNode): Size => {
  if (node.kind === "pane") return LEAST_PANE;
  const parts = node.parts.map((part) => leastOf(part.node));
  const sum = (sizes: readonly number[]) => sizes.reduce((total, size) => total + size, 0);
  const widths = parts.map((size) => size.width);
  const heights = parts.map((size) => size.height);
  return node.direction === "row"
    ? { width: sum(widths), height: Math.max(...heights) }
    : { width: Math.max(...widths), height: sum(heights) };
};

const hasRoom = (node: LayoutNode, room: Size): boolean => {
  const least = leastOf(node);
  return least.width <= room.width && least.height <= room.height;
};

/** Whether every pane can be shown in `room`. */
export const fits = (layout: PaneLayout, room: Size): boolean => hasRoom(layout.root, room);

/** `node` without the panes `hidden`, whose room goes to those beside them by their shares; undefined when none is left. */
export const withoutPanes = (
  node: LayoutNode,
  hidden: readonly NodeId[],
): LayoutNode | undefined => {
  if (node.kind === "pane") return hidden.includes(node.id) ? undefined : node;
  const parts = node.parts.flatMap((part): readonly Part[] => {
    const left = withoutPanes(part.node, hidden);
    return left === undefined ? [] : [{ ...part, node: left }];
  });
  return joined(node.id, node.direction, parts);
};

/**
 * The panes to hide for the others to fit in `room`: those longest not used
 * first, the first in the list the first to go; never the one in use. They
 * stay in the layout, so with more room they are back where they were, and
 * using one (`use`) shows it now and hides another.
 */
export const hiddenPanes = (layout: PaneLayout, room: Size): readonly NodeId[] => {
  const hidden: NodeId[] = [];
  for (const id of layout.used.slice(1).toReversed()) {
    const left = withoutPanes(layout.root, hidden);
    if (left === undefined || hasRoom(left, room)) break;
    hidden.push(id);
  }
  return hidden;
};

/** How large each pane and each split is in `room` by their shares, those `hidden` left out. */
export const sizesIn = (
  layout: PaneLayout,
  room: Size,
  hidden: readonly NodeId[] = [],
): ReadonlyMap<NodeId, Size> => {
  const sizes = new Map<NodeId, Size>();
  const measure = (node: LayoutNode, size: Size): void => {
    sizes.set(node.id, size);
    if (node.kind === "pane") return;
    for (const { node: part, share } of node.parts) {
      measure(
        part,
        node.direction === "row"
          ? { ...size, width: size.width * share }
          : { ...size, height: size.height * share },
      );
    }
  };
  const root = withoutPanes(layout.root, hidden);
  if (root !== undefined) measure(root, room);
  return sizes;
};

/**
 * Splits as `split` does, in `room`: when any pane would be less than its
 * least, all are made as large as each other instead. Undefined when there
 * is no room for one more, as when some are hidden already.
 */
export const splitIn = (
  layout: PaneLayout,
  id: NodeId,
  item: PaneItem,
  direction: Direction,
  room: Size,
): PaneLayout | undefined => {
  const added = split(layout, id, item, direction);
  if (!fits(added, room)) return undefined;
  const sizes = sizesIn(added, room);
  const isTooSmall = panesOf(added).some((pane) => {
    const size = sizes.get(pane.id);
    return size !== undefined && (size.width < LEAST_PANE.width || size.height < LEAST_PANE.height);
  });
  return isTooSmall ? evenOut(added) : added;
};

/** The line between two parts of a split, by the IDs of all three; those between the two, if any, are hidden. */
export type Boundary = {
  readonly split: NodeId;
  readonly before: NodeId;
  readonly after: NodeId;
};

/**
 * Moves the line `at`: of what the two beside it have together, the one
 * before it gets `share`, 0.5 for as much as each other, as far as each
 * keeps its least in `room`. Nothing else changes.
 */
export const resize = (
  layout: PaneLayout,
  at: Boundary,
  share: number,
  room: Size,
  hidden: readonly NodeId[] = [],
): PaneLayout => {
  const sizes = sizesIn(layout, room, hidden);
  const moved = (node: LayoutNode): LayoutNode => {
    if (node.kind === "pane") return node;
    if (node.id !== at.split) {
      const parts = node.parts.map((part) => {
        const changed = moved(part.node);
        return changed === part.node ? part : { ...part, node: changed };
      });
      return parts.every((part, index) => part === node.parts[index]) ? node : { ...node, parts };
    }
    const beside = (id: NodeId) => {
      const part = node.parts.find((each) => each.node.id === id);
      const seen = part && withoutPanes(part.node, hidden);
      const size = seen && sizes.get(seen.id);
      if (part === undefined || seen === undefined || size === undefined) return undefined;
      return {
        part,
        size: along(size, node.direction),
        least: along(leastOf(seen), node.direction),
      };
    };
    const before = beside(at.before);
    const after = beside(at.after);
    if (before === undefined || after === undefined || before.part === after.part) return node;
    const both = before.size + after.size;
    if (before.least + after.least > both) return node;
    const kept = Math.min(Math.max(share, before.least / both), 1 - after.least / both);
    const together = before.part.share + after.part.share;
    return {
      ...node,
      parts: node.parts.map((part) => {
        if (part === before.part) return { ...part, share: together * kept };
        return part === after.part ? { ...part, share: together * (1 - kept) } : part;
      }),
    };
  };
  const root = moved(layout.root);
  return root === layout.root ? layout : { ...layout, root };
};

/** Where a pane is, as parts of the whole: 0 at the left and the top, 1 at the other end. */
export type Place = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/** The line between two parts of a split, which `resize` moves: where it starts, and how long it is, as parts of the whole. */
export type Line = {
  readonly at: Boundary;
  /** That of the split: `row` for a line from the top down. */
  readonly direction: Direction;
  readonly x: number;
  readonly y: number;
  readonly length: number;
  /** How much of the whole what is before it takes, and that with what is after it. */
  readonly before: number;
  readonly both: number;
  /** The least the two can be, in CSS pixels. */
  readonly leastBefore: number;
  readonly leastAfter: number;
};

/** Where each pane is and each line between them, those `hidden` left out. */
export const placesIn = (
  layout: PaneLayout,
  hidden: readonly NodeId[] = [],
): { readonly panes: ReadonlyMap<NodeId, Place>; readonly lines: readonly Line[] } => {
  const panes = new Map<NodeId, Place>();
  const lines: Line[] = [];
  const put = (node: LayoutNode, place: Place): void => {
    if (node.kind === "pane") {
      panes.set(node.id, place);
      return;
    }
    const { direction } = node;
    const isRow = direction === "row";
    let start = isRow ? place.x : place.y;
    let last: { readonly id: NodeId; readonly size: number; readonly least: number } | undefined;
    // By their own IDs, which `resize` knows them by, however little of them is left.
    const seen = wholeOf(
      node.parts.filter((part) => withoutPanes(part.node, hidden) !== undefined),
    );
    for (const part of seen) {
      const { id } = part.node;
      const size = part.share * (isRow ? place.width : place.height);
      const least = along(leastOf(withoutPanes(part.node, hidden) ?? part.node), direction);
      if (last !== undefined) {
        lines.push({
          at: { split: node.id, before: last.id, after: id },
          direction,
          x: isRow ? start : place.x,
          y: isRow ? place.y : start,
          length: isRow ? place.height : place.width,
          before: last.size,
          both: last.size + size,
          leastBefore: last.least,
          leastAfter: least,
        });
      }
      put(
        part.node,
        isRow ? { ...place, x: start, width: size } : { ...place, y: start, height: size },
      );
      last = { id, size, least };
      start += size;
    }
  };
  put(layout.root, { x: 0, y: 0, width: 1, height: 1 });
  return { panes, lines };
};
