/**
 * How the main area is divided into panes (窗格), and what each shows: a
 * tree of splits, side by side or one above another, with the panes as its
 * leaves. Every operation gives a new layout, or the same one when it
 * changes nothing. A pane not in the layout changes nothing either.
 */
import { panic } from "../../lib/result/index.ts";
import { type PaneItem, sameItem } from "./pane-item.ts";

/** Names a pane or a split in its layout; never given twice in it, not even after a pane is closed. */
export type NodeId = number;

/** A pane holds several things and shows one of them, for tabs to come; so far it is always one. */
export type Pane = {
  readonly kind: "pane";
  readonly id: NodeId;
  /** At least one. */
  readonly items: readonly PaneItem[];
  /** Which of `items` it shows. */
  readonly shown: number;
};

/** `row`: side by side, from left to right. `column`: one above another, from the top. */
export type Direction = "row" | "column";

/** A node in a split, and how much of the split it takes, more than 0; the shares of a split add up to 1. */
export type Part = { readonly node: LayoutNode; readonly share: number };

export type Split = {
  readonly kind: "split";
  readonly id: NodeId;
  readonly direction: Direction;
  /** Two or more, none of them a split of the same direction. */
  readonly parts: readonly Part[];
};

export type LayoutNode = Pane | Split;

export type PaneLayout = {
  readonly root: LayoutNode;
  /** Every pane, the last used first: the first is the one in use (正在用的窗格). */
  readonly used: readonly NodeId[];
  /** The next pane or split has this ID. */
  readonly next: NodeId;
};

export const onePane = (item: PaneItem): PaneLayout => ({
  root: { kind: "pane", id: 1, items: [item], shown: 0 },
  used: [1],
  next: 2,
});

const panesIn = (node: LayoutNode): readonly Pane[] =>
  node.kind === "pane" ? [node] : node.parts.flatMap((part) => panesIn(part.node));

/** The panes, from the left and from the top. */
export const panesOf = (layout: PaneLayout): readonly Pane[] => panesIn(layout.root);

export const paneAt = (layout: PaneLayout, id: NodeId): Pane | undefined =>
  panesOf(layout).find((pane) => pane.id === id);

/** The pane in use (正在用的窗格): there is always exactly one. */
export const inUse = (layout: PaneLayout): Pane => {
  const [first] = layout.used;
  const pane = first === undefined ? undefined : paneAt(layout, first);
  return pane ?? panic("the pane in use is not in the layout");
};

/** What `pane` shows. */
export const shownIn = (pane: Pane): PaneItem =>
  pane.items[pane.shown] ?? panic("a pane shows what is not in it");

/** `parts` with shares that add up to 1. */
export const wholeOf = (parts: readonly Part[]): readonly Part[] => {
  const total = parts.reduce((sum, part) => sum + part.share, 0);
  // They do already, but for rounding: left alone, a layout read back is the one written.
  if (Math.abs(total - 1) < 1e-9) return parts;
  return parts.map((part) => ({ ...part, share: part.share / total }));
};

/** `parts` in `direction`: a split of it, those of a split the same way in its place; the part itself when it is one. */
export const joined = (
  id: NodeId,
  direction: Direction,
  parts: readonly Part[],
): LayoutNode | undefined => {
  const [only, another] = parts;
  if (another === undefined) return only?.node;
  const flat = parts.flatMap(({ node, share }) =>
    node.kind === "split" && node.direction === direction
      ? node.parts.map((inner) => ({ ...inner, share: inner.share * share }))
      : [{ node, share }],
  );
  return { kind: "split", id, direction, parts: wholeOf(flat) };
};

/** The tree with each pane as `change` makes it; the same nodes where nothing changed. */
const mapPanes = (node: LayoutNode, change: (pane: Pane) => Pane): LayoutNode => {
  if (node.kind === "pane") return change(node);
  const parts = node.parts.map((part) => {
    const changed = mapPanes(part.node, change);
    return changed === part.node ? part : { ...part, node: changed };
  });
  return parts.every((part, index) => part === node.parts[index]) ? node : { ...node, parts };
};

const withRoot = (layout: PaneLayout, root: LayoutNode): PaneLayout =>
  root === layout.root ? layout : { ...layout, root };

/** The pane `id` is in use from now on; one hidden (`hiddenPanes`) shows by this. */
export const use = (layout: PaneLayout, id: NodeId): PaneLayout =>
  layout.used[0] === id || !layout.used.includes(id)
    ? layout
    : { ...layout, used: [id, ...layout.used.filter((each) => each !== id)] };

/** `item` in place of what the pane `id` shows; which pane is in use stays. */
export const show = (layout: PaneLayout, id: NodeId, item: PaneItem): PaneLayout =>
  withRoot(
    layout,
    mapPanes(layout.root, (pane) =>
      pane.id !== id || sameItem(shownIn(pane), item)
        ? pane
        : { ...pane, items: pane.items.with(pane.shown, item) },
    ),
  );

/** Opens `item` in the pane `id`, in place of what it shows, and has it in use. */
export const open = (layout: PaneLayout, id: NodeId, item: PaneItem): PaneLayout =>
  use(show(layout, id, item), id);

/** How many panes are next to each other in `node` at most, along `direction`. */
const acrossOf = (node: LayoutNode, direction: Direction): number => {
  if (node.kind === "pane") return 1;
  const counts = node.parts.map((part) => acrossOf(part.node, direction));
  return node.direction === direction
    ? counts.reduce((sum, count) => sum + count, 0)
    : Math.max(...counts);
};

/** Makes all panes as wide as each other, and as high, as far as the tree allows. */
export const evenOut = (layout: PaneLayout): PaneLayout => {
  const even = (node: LayoutNode): LayoutNode =>
    node.kind === "pane"
      ? node
      : {
          ...node,
          parts: wholeOf(
            node.parts.map((part) => ({
              node: even(part.node),
              share: acrossOf(part.node, node.direction),
            })),
          ),
        };
  return withRoot(layout, even(layout.root));
};

/**
 * How far off a share is that nobody sees. A line is put at whole pixels, so
 * one moved back may be half of one off: this much of the narrowest two
 * panes there can be. Several moved back can add up to more, and are not even.
 */
const UNSEEN_SHARE = 0.5 / 640;

/** Whether all panes are as large as each other, as `evenOut` makes them: nobody has them another way. */
const isEven = (layout: PaneLayout): boolean => {
  const even = (node: LayoutNode): boolean => {
    if (node.kind === "pane") return true;
    const across = acrossOf(node, node.direction);
    return node.parts.every(
      (part) =>
        Math.abs(part.share - acrossOf(part.node, node.direction) / across) <= UNSEEN_SHARE &&
        even(part.node),
    );
  };
  return even(layout.root);
};

/**
 * Opens `item` in a pane of its own after the pane `id`, on its right or
 * below it; the new pane is in use. Panes all as large as each other stay so;
 * else the new one takes half of what the pane `id` took, and no other
 * changes. For a window there may be no room in, `splitIn`.
 */
export const split = (
  layout: PaneLayout,
  id: NodeId,
  item: PaneItem,
  direction: Direction,
): PaneLayout => {
  if (paneAt(layout, id) === undefined) return layout;
  const added: Pane = { kind: "pane", id: layout.next, items: [item], shown: 0 };
  const divided = (node: LayoutNode): LayoutNode => {
    if (node.id === id) {
      const halves = [node, added].map((half) => ({ node: half, share: 0.5 }));
      return { kind: "split", id: layout.next + 1, direction, parts: halves };
    }
    if (node.kind === "pane") return node;
    const parts = node.parts.map((part) => ({ ...part, node: divided(part.node) }));
    return joined(node.id, node.direction, parts) ?? node;
  };
  const next = {
    root: divided(layout.root),
    used: [added.id, ...layout.used],
    next: layout.next + 2,
  };
  return isEven(layout) ? evenOut(next) : next;
};

/**
 * Closes the pane `id`: what is before it takes its room, or what is after
 * it when it is the first, and is in use when it was. Panes all as large as
 * each other share the room and stay so. The only pane stays.
 */
export const close = (layout: PaneLayout, id: NodeId): PaneLayout => {
  if (layout.root.id === id || paneAt(layout, id) === undefined) return layout;
  /** The panes in what took the room. */
  let taking: readonly NodeId[] = [];
  const without = (node: LayoutNode): LayoutNode => {
    if (node.kind === "pane") return node;
    const at = node.parts.findIndex((part) => part.node.id === id);
    const gone = node.parts[at];
    if (gone === undefined) {
      const parts = node.parts.map((part) => ({ ...part, node: without(part.node) }));
      return joined(node.id, node.direction, parts) ?? node;
    }
    const taker = node.parts[at === 0 ? 1 : at - 1];
    if (taker === undefined) return panic("a split of one part");
    taking = panesIn(taker.node).map((pane) => pane.id);
    const parts = node.parts
      .filter((part) => part !== gone)
      .map((part) => (part === taker ? { ...part, share: part.share + gone.share } : part));
    return joined(node.id, node.direction, parts) ?? node;
  };
  const root = without(layout.root);
  const used = layout.used.filter((each) => each !== id);
  const left = { ...layout, root, used };
  const closed = isEven(layout) ? evenOut(left) : left;
  if (layout.used[0] !== id) return closed;
  return use(closed, used.find((each) => taking.includes(each)) ?? inUse(closed).id);
};

/** Files and folders moved: each pane has them at the path `now` gives for theirs. */
export const pathsChanged = (layout: PaneLayout, now: (path: string) => string): PaneLayout => {
  const moved = (item: PaneItem): PaneItem => {
    if (item.kind !== "file" && item.kind !== "folder" && item.kind !== "history") return item;
    const path = now(item.path);
    return path === item.path ? item : { ...item, path };
  };
  return withRoot(
    layout,
    mapPanes(layout.root, (pane) => {
      const items = pane.items.map(moved);
      return items.every((item, index) => item === pane.items[index]) ? pane : { ...pane, items };
    }),
  );
};
