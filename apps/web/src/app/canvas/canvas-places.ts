/**
 * Where the person last was on each canvas (白板): the view, kept in
 * localStorage on this device, never in the `.canvas` file. Without storage
 * a canvas opens showing all of it each time.
 */
import type { View } from "@kushi/core/core/canvas/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { readJsonSetting, writeOfVault } from "../storage/local-settings.ts";

/** By the vault's name, as all this device keeps of a vault is, then the canvas's path. */
const storageKey = (vaultName: string, path: NotePath): string =>
  `kushi-canvas-place:${vaultName}:${path}`;

/**
 * Where the canvas at `path` was left, in whichever pane (窗格) it was moved in
 * last; undefined when it was never open here. Where each of several panes
 * has it is with the panes (`WindowLayouts`).
 */
export const canvasPlace = (vaultName: string, path: NotePath): View | undefined => {
  const kept = readJsonSetting(storageKey(vaultName, path));
  if (!isRecord(kept)) return undefined;
  const { x, y, zoom } = kept;
  return typeof x === "number" && typeof y === "number" && typeof zoom === "number" && zoom > 0
    ? { x, y, zoom }
    : undefined;
};

/** Keeps where the person is on the canvas at `path`. */
export const keepCanvasPlace = (vaultName: string, path: NotePath, { x, y, zoom }: View): void =>
  writeOfVault(vaultName, storageKey(vaultName, path), JSON.stringify({ x, y, zoom }));

/** The file at `path` was deleted: another canvas there begins anew. */
export const forgetCanvasPlace = (vaultName: string, path: NotePath): void =>
  writeOfVault(vaultName, storageKey(vaultName, path), undefined);

/** Kushi moved or renamed files, each from a path to another: a canvas keeps its place. */
export const moveCanvasPlaces = (
  vaultName: string,
  moves: ReadonlyMap<NotePath, NotePath>,
): void => {
  // All read before any is written, for two that trade names.
  const places = [...moves].map(([from, to]) => ({ from, to, kept: canvasPlace(vaultName, from) }));
  for (const { from, kept } of places) {
    if (kept !== undefined) writeOfVault(vaultName, storageKey(vaultName, from), undefined);
  }
  for (const { to, kept } of places) {
    if (kept !== undefined) keepCanvasPlace(vaultName, to, kept);
  }
};
