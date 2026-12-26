/**
 * The panes (窗格) of a vault as this device keeps them, from one time to the
 * next (ADR 0025). Each window has its own, in sessionStorage, for when it is
 * loaded again; one more, in localStorage, is as the person last had them in
 * any window, and is what Kushi begins with at `/`. An address opened by
 * itself is shown alone, and changes neither until the person changes the
 * panes in that window.
 */
import type { View } from "@kushi/core/core/canvas/index.ts";
import {
  type CanvasLeft,
  type KeptLayout,
  keptMoved,
  keptWithout,
  type NodeId,
  type PaneItem,
  type PaneLayout,
  panesToStart,
  parseKeptLayout,
  withCanvasLeft,
  writeKeptLayout,
} from "@kushi/core/core/panes/index.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { forgottenSince, keepingFor } from "../storage/local-settings.ts";

/** An entry of the history as the page is loaded at it. */
type LoadedAt = {
  readonly address: PaneItem;
  /** The pane it is of, if it is one Kushi made. */
  readonly pane: NodeId | undefined;
  /** Names it among all entries. */
  readonly entry: string | undefined;
};

export type WindowLayouts = {
  /** The panes to begin with at an entry; what comes of them is kept from then on. */
  readonly start: (at: LoadedAt) => { readonly layout: PaneLayout; readonly isKept: boolean };
  /** The panes became `layout`, at the entry `entry`: by what the person did, or else only the same things under other names. */
  readonly changed: (layout: PaneLayout, entry: string | undefined, by: "person" | "app") => void;
  /** Kushi moved files: `now` gives where what was at a path is. The panes change after this. */
  readonly moved: (now: (path: string) => string) => void;
  /** The file at `path` was deleted. The panes change after this. */
  readonly deleted: (path: string) => void;
  /** Where the canvas (白板) at `path` was left in the pane `pane`. */
  readonly canvasIn: (pane: NodeId, path: string) => View | undefined;
  readonly leftCanvas: (left: CanvasLeft) => void;
  /** The page may be about to go for good. */
  readonly leaving: () => void;
  /** Keeps nothing until the next `start`: the panes are to be left for another vault's, not by the person's choice. */
  readonly pause: () => void;
};

/** By the vault's name, as all this device keeps of a vault is (recent-notes.ts). */
const storageKey = (vaultName: string) => `kushi-panes:${vaultName}`;

export const createWindowLayouts = (vaultName: string): WindowLayouts => {
  const window = keepingFor(vaultName, storageKey(vaultName), "window");
  const device = keepingFor(vaultName, storageKey(vaultName), "device");
  const read = (from: typeof window): KeptLayout | undefined => {
    const text = from.read();
    const kept = text === undefined ? undefined : parseKeptLayout(text);
    return kept !== undefined && forgottenSince(vaultName, kept.at) ? undefined : kept;
  };

  /** Names this window, as long as the page is not loaded again. */
  const me = crypto.randomUUID();
  /** The panes now; undefined before they are there, and while there is nothing to keep of them. */
  let now: PaneLayout | undefined;
  let entry: string | undefined;
  /** Whether what they are is only what an address opened by itself names. */
  let isAlone = true;
  /** Whose the panes are: this window's once the person changed them here, and until then who left them so. */
  let by: string = me;
  /** When the panes here were kept last: at another time, the device's were by another window since. */
  let deviceAt: number | undefined;
  let canvases: readonly CanvasLeft[] = [];

  const keep = (isLast = false) => {
    if (now === undefined || isAlone) return;
    const at = Date.now();
    const text = writeKeptLayout({ layout: now, canvases, by, at, entry });
    window.write(text);
    // The phone layout begins with its list, and its one pane is nothing for a computer's window to begin with.
    if (inPhoneLayout()) return;
    const last = read(device);
    if (!isLast && (last?.by !== by || last.at !== deviceAt)) return;
    device.write(text);
    deviceAt = at;
  };
  /** Changes what the device keeps, whoever's it is. */
  const inDevice = (change: (kept: KeptLayout) => KeptLayout) => {
    const kept = read(device);
    if (kept !== undefined) device.write(writeKeptLayout(change(kept)));
  };

  return {
    start: ({ address, pane, entry: at }) => {
      const own = read(window);
      const { layout, from } = panesToStart({
        address,
        pane,
        isOwn: pane !== undefined || (at !== undefined && at === own?.entry),
        phone: inPhoneLayout(),
        window: own,
        device: read(device),
      });
      now = layout;
      entry = at;
      isAlone = from === undefined;
      by = from?.by ?? me;
      deviceAt = from?.at;
      canvases = from?.canvases ?? [];
      return { layout, isKept: from !== undefined };
    },
    changed: (layout, at, whose) => {
      if (now === undefined) return;
      now = layout;
      entry = at;
      if (whose === "person") {
        isAlone = false;
        by = me;
      }
      keep(whose === "person");
    },
    moved: (movedTo) => {
      canvases = canvases.map((left) => ({ ...left, path: movedTo(left.path) }));
      inDevice((kept) => keptMoved(kept, movedTo));
    },
    deleted: (path) => {
      canvases = canvases.filter((left) => left.path !== path);
      inDevice((kept) => keptWithout(kept, path));
    },
    canvasIn: (pane, path) =>
      canvases.find((left) => left.pane === pane && left.path === path)?.view,
    leftCanvas: (left) => {
      canvases = withCanvasLeft(canvases, left);
    },
    leaving: () => keep(),
    pause: () => {
      now = undefined;
    },
  };
};
