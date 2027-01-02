/**
 * What a device keeps of the panes (窗格) of a vault: the layout, and where
 * each pane was on its canvases (白板). A window keeps its own, and one more
 * is of the vault, whichever window changed the panes last: the one Kushi
 * starts with.
 */
import { parseJson } from "../../lib/json/index.ts";
import { isRecord } from "../../lib/record/index.ts";
import type { View } from "../canvas/index.ts";
import type { Day } from "../tasks/index.ts";
import { parseLayout, writeLayout } from "./layout-file.ts";
import {
  inUse,
  type NodeId,
  onePane,
  open,
  paneAt,
  type PaneLayout,
  panesOf,
  pathsChanged,
  show,
  shownIn,
} from "./layout.ts";
import type { PaneItem } from "./pane-item.ts";

/** Where the canvas at `path` was left in the pane `pane`. */
export type CanvasLeft = { readonly pane: NodeId; readonly path: string; readonly view: View };

/** The most canvases a layout has the places of; past this the one moved in longest ago goes. */
export const CANVASES_LIMIT = 100;

export type KeptLayout = {
  /** Names the panes as one window has them, from its first change on: what its entries of the history are of. */
  readonly id: string;
  readonly layout: PaneLayout;
  /** The one moved in last first; none of a pane no longer there. */
  readonly canvases: readonly CanvasLeft[];
  /** Names the window whose layout it is. */
  readonly by: string;
  /** When it was kept, in milliseconds. */
  readonly at: number;
  /** Names the entry of the history the window was at. */
  readonly entry?: string | undefined;
};

const VERSION = 1;

/** `canvases` without those of panes that are not in `layout`. */
const canvasesIn = (layout: PaneLayout, canvases: readonly CanvasLeft[]): readonly CanvasLeft[] => {
  const kept = canvases.filter(({ pane }) => paneAt(layout, pane) !== undefined);
  return kept.length === canvases.length ? canvases : kept;
};

export const writeKeptLayout = ({ id, layout, canvases, by, at, entry }: KeptLayout): string =>
  JSON.stringify({
    version: VERSION,
    id,
    layout: writeLayout(layout),
    canvases: canvasesIn(layout, canvases),
    by,
    at,
    entry,
  });

const canvasLeftIn = (value: unknown): readonly CanvasLeft[] => {
  if (!isRecord(value) || !isRecord(value["view"])) return [];
  const { pane, path, view } = value;
  const { x, y, zoom } = value["view"];
  const isView = typeof x === "number" && typeof y === "number" && typeof zoom === "number";
  return typeof pane === "number" &&
    typeof path === "string" &&
    view !== undefined &&
    isView &&
    zoom > 0
    ? [{ pane, path, view: { x, y, zoom } }]
    : [];
};

/** What `text` keeps, as `writeKeptLayout` wrote it; undefined when it is another version's, or damaged. On `today`, for what an earlier version named no day of. */
export const parseKeptLayout = (text: string, today: Day): KeptLayout | undefined => {
  const value = parseJson(text);
  if (value._tag === "Err" || !isRecord(value.value) || value.value["version"] !== VERSION) {
    return undefined;
  }
  const { id, layout: written, canvases, by, at, entry } = value.value;
  const layout = typeof written === "string" ? parseLayout(written, today) : undefined;
  if (layout?._tag !== "Ok" || typeof by !== "string" || typeof at !== "number") return undefined;
  if (typeof id !== "string") return undefined;
  return {
    id,
    layout: layout.value,
    canvases: canvasesIn(
      layout.value,
      Array.isArray(canvases) ? canvases.flatMap(canvasLeftIn) : [],
    ),
    by,
    at,
    ...(typeof entry === "string" ? { entry } : {}),
  };
};

/** The person is at `view` on the canvas at `path` in the pane `pane`. */
export const withCanvasLeft = (
  canvases: readonly CanvasLeft[],
  left: CanvasLeft,
): readonly CanvasLeft[] =>
  [left, ...canvases.filter((it) => it.pane !== left.pane || it.path !== left.path)].slice(
    0,
    CANVASES_LIMIT,
  );

/** Kushi moved files or folders: `now` gives where what was at a path is. */
export const keptMoved = (kept: KeptLayout, now: (path: string) => string): KeptLayout => ({
  ...kept,
  layout: pathsChanged(kept.layout, now),
  canvases: kept.canvases.map((left) => ({ ...left, path: now(left.path) })),
});

/** The file at `path` was deleted: a pane that has it, or its change history, has nothing chosen. */
export const keptWithout = (kept: KeptLayout, path: string): KeptLayout => ({
  ...kept,
  layout: panesOf(kept.layout).reduce((layout, pane) => {
    const item = shownIn(pane);
    return (item.kind === "file" || item.kind === "history") && item.path === path
      ? show(layout, pane.id, { kind: "start" })
      : layout;
  }, kept.layout),
  canvases: kept.canvases.filter((left) => left.path !== path),
});

/** The page as it is loaded: what is kept, and what the address asks for. */
export type Loaded = {
  readonly address: PaneItem;
  /** The pane the entry of the history is of, if it is one Kushi made. */
  readonly pane: NodeId | undefined;
  /** Whether the entry is one this window's panes were at: it is loaded again, or gone back to. */
  readonly isOwn: boolean;
  /** Whether it is the phone layout, where `/` is the list page (清單頁). */
  readonly phone: boolean;
  readonly window: KeptLayout | undefined;
  readonly device: KeptLayout | undefined;
};

/**
 * The panes a page begins with, and what was kept they are from: the
 * window's own, loaded again, with what the address names in its pane; the
 * window's or else the last there was, at `/`; and what an address opened by
 * itself names, alone.
 */
export const panesToStart = ({
  address,
  pane,
  isOwn,
  phone,
  window,
  device,
}: Loaded): { readonly layout: PaneLayout; readonly from: KeptLayout | undefined } => {
  if (address.kind === "start" && !phone) {
    const from = window ?? device;
    if (from !== undefined) return { layout: from.layout, from };
  } else if (isOwn && window !== undefined) {
    const { layout } = window;
    const at = (pane === undefined ? undefined : paneAt(layout, pane)) ?? inUse(layout);
    return { layout: open(layout, at.id, address), from: window };
  }
  return { layout: onePane(address), from: undefined };
};
