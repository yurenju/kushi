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
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { forgottenSince, keepingFor } from "../storage/local-settings.ts";

/** An entry of the history as the page is loaded at it. */
type LoadedAt = {
  readonly address: PaneItem;
  /** The pane it is of, if it is one Kushi made. */
  readonly pane: NodeId | undefined;
  /** The panes that is one of (`WindowLayouts.id`). */
  readonly of: string | undefined;
  /** Names it among all entries. */
  readonly entry: string | undefined;
};

export type WindowLayouts = {
  /** Names the panes begun with, for the entries made of them: loaded again there, this window has them again, once they were kept. */
  readonly id: () => string;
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
  /** Keeps them as they are, and nothing after until the next `start`: they are to be left for another vault's, or for the same one read from elsewhere, not by the person's choice. */
  readonly pause: () => void;
};

/** By the vault's name, as all this device keeps of a vault is (recent-notes.ts). */
const storageKey = (vaultName: string) => `kushi-panes:${vaultName}`;

export const createWindowLayouts = (vaultName: string, today: () => Day): WindowLayouts => {
  const window = keepingFor(vaultName, storageKey(vaultName), "window");
  const device = keepingFor(vaultName, storageKey(vaultName), "device");
  const read = (from: typeof window): KeptLayout | undefined => {
    const text = from.read();
    const kept = text === undefined ? undefined : parseKeptLayout(text, today());
    return kept !== undefined && forgottenSince(vaultName, kept.at) ? undefined : kept;
  };

  /** Names this window, as long as the page is not loaded again. */
  const me = crypto.randomUUID();
  /** The panes now; undefined before they are there, and while there is nothing to keep of them. */
  let now: PaneLayout | undefined;
  let entry: string | undefined;
  let id: string = me;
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
    const text = writeKeptLayout({ id, layout: now, canvases, by, at, entry });
    window.write(text);
    // The phone layout begins with its list, and its one pane is nothing for a computer's window to begin with.
    if (inPhoneLayout()) return;
    const last = read(device);
    if (!isLast && (last?.by !== by || last.at !== deviceAt)) return;
    device.write(text);
    deviceAt = at;
  };
  /** Changes all that is kept: the device's, whoever's it is, and this window's, which may not be the panes on screen. */
  const inKept = (change: (kept: KeptLayout) => KeptLayout) => {
    for (const where of [device, window]) {
      const kept = read(where);
      if (kept !== undefined) where.write(writeKeptLayout(change(kept)));
    }
  };

  return {
    id: () => id,
    start: ({ address, pane, of, entry: at }) => {
      const own = read(window);
      const { layout, from } = panesToStart({
        address,
        pane,
        isOwn: own !== undefined && (of === own.id || (at !== undefined && at === own.entry)),
        phone: inPhoneLayout(),
        window: own,
        device: read(device),
      });
      now = layout;
      entry = at;
      // Those of another window are this one's own from here on.
      id = from !== undefined && from === own ? own.id : me;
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
      inKept((kept) => keptMoved(kept, movedTo));
    },
    deleted: (path) => {
      canvases = canvases.filter((left) => left.path !== path);
      inKept((kept) => keptWithout(kept, path));
    },
    canvasIn: (pane, path) =>
      canvases.find((left) => left.pane === pane && left.path === path)?.view,
    leftCanvas: (left) => {
      canvases = withCanvasLeft(canvases, left);
    },
    leaving: () => keep(),
    pause: () => {
      keep();
      now = undefined;
    },
  };
};
