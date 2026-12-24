/**
 * Where the person last was on each canvas (白板): the view, kept in
 * localStorage on this device, never in the `.canvas` file. Without storage
 * a canvas opens showing all of it each time.
 */
import type { View } from "@kushi/core/core/canvas/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { readJsonSetting, writeSetting } from "../storage/local-settings.ts";

/** By the vault's name, as all this device keeps of a vault is, then the canvas's path. */
const storageKey = (vaultName: string, path: NotePath): string =>
  `kushi-canvas-place:${vaultName}:${path}`;

/** Where the canvas at `path` was left; undefined when it was never open here. */
export const canvasPlace = (vaultName: string, path: NotePath): View | undefined => {
  const kept = readJsonSetting(storageKey(vaultName, path));
  if (!isRecord(kept)) return undefined;
  const { x, y, zoom } = kept;
  return typeof x === "number" && typeof y === "number" && typeof zoom === "number" && zoom > 0
    ? { x, y, zoom }
    : undefined;
};

export const keepCanvasPlace = (vaultName: string, path: NotePath, view: View): void =>
  writeSetting(storageKey(vaultName, path), JSON.stringify(view));

/** Kushi moved or renamed files, each from a path to another: a canvas keeps its place. */
export const moveCanvasPlaces = (
  vaultName: string,
  moves: ReadonlyMap<NotePath, NotePath>,
): void => {
  // All read before any is written, for two that trade names.
  const places = [...moves].map(([from, to]) => ({ from, to, view: canvasPlace(vaultName, from) }));
  for (const { from, view } of places) {
    if (view !== undefined) writeSetting(storageKey(vaultName, from), undefined);
  }
  for (const { to, view } of places) {
    if (view !== undefined) keepCanvasPlace(vaultName, to, view);
  }
};
