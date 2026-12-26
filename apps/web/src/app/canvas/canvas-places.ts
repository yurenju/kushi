/**
 * Where the person last was on each canvas (白板): the view, kept in
 * localStorage on this device, never in the `.canvas` file. Without storage
 * a canvas opens showing all of it each time.
 */
import type { View } from "@kushi/core/core/canvas/index.ts";
import type { NodeId } from "@kushi/core/core/panes/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { readJsonSetting, writeSetting } from "../storage/local-settings.ts";

/** By the vault's name, as all this device keeps of a vault is, then the canvas's path. */
const storageKey = (vaultName: string, path: NotePath): string =>
  `kushi-canvas-place:${vaultName}:${path}`;

/** What is kept of a canvas: where the person last was, in whichever pane, and where in each. */
type KeptPlaces = { readonly last: View; readonly panes: Readonly<Record<string, View>> };

const viewIn = (kept: unknown): View | undefined => {
  if (!isRecord(kept)) return undefined;
  const { x, y, zoom } = kept;
  return typeof x === "number" && typeof y === "number" && typeof zoom === "number" && zoom > 0
    ? { x, y, zoom }
    : undefined;
};

const placesOf = (vaultName: string, path: NotePath): KeptPlaces | undefined => {
  const kept = readJsonSetting(storageKey(vaultName, path));
  const last = viewIn(kept);
  if (last === undefined || !isRecord(kept)) return undefined;
  const panes = isRecord(kept["panes"]) ? Object.entries(kept["panes"]) : [];
  return {
    last,
    panes: Object.fromEntries(
      panes.flatMap(([pane, place]) => {
        const view = viewIn(place);
        return view === undefined ? [] : [[pane, view]];
      }),
    ),
  };
};

const keep = (vaultName: string, path: NotePath, { last, panes }: KeptPlaces): void =>
  writeSetting(
    storageKey(vaultName, path),
    JSON.stringify(Object.keys(panes).length === 0 ? last : { ...last, panes }),
  );

/**
 * Where the canvas at `path` was left: in the pane (窗格) `pane`, if it was
 * open there, or else in the one it was moved in last; undefined when it was
 * never open here.
 */
export const canvasPlace = (vaultName: string, path: NotePath, pane?: NodeId): View | undefined => {
  const kept = placesOf(vaultName, path);
  return (pane === undefined ? undefined : kept?.panes[pane]) ?? kept?.last;
};

/** Keeps where the person is on the canvas at `path`; for `pane` by itself while there are several, and with one alone for whichever comes. */
export const keepCanvasPlace = (
  vaultName: string,
  path: NotePath,
  view: View,
  pane?: NodeId,
): void => {
  const others = pane === undefined ? {} : placesOf(vaultName, path)?.panes;
  keep(vaultName, path, {
    last: view,
    panes: pane === undefined ? {} : { ...others, [pane]: view },
  });
};

/** The file at `path` was deleted: another canvas there begins anew. */
export const forgetCanvasPlace = (vaultName: string, path: NotePath): void =>
  writeSetting(storageKey(vaultName, path), undefined);

/** Kushi moved or renamed files, each from a path to another: a canvas keeps its place. */
export const moveCanvasPlaces = (
  vaultName: string,
  moves: ReadonlyMap<NotePath, NotePath>,
): void => {
  // All read before any is written, for two that trade names.
  const places = [...moves].map(([from, to]) => ({ from, to, kept: placesOf(vaultName, from) }));
  for (const { from, kept } of places) {
    if (kept !== undefined) writeSetting(storageKey(vaultName, from), undefined);
  }
  for (const { to, kept } of places) {
    if (kept !== undefined) keep(vaultName, to, kept);
  }
};
