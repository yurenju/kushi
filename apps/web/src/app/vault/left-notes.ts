/**
 * What there is to come back to of the notes left: where the person was in
 * each (記得位置), kept on this device per vault, and what they can still
 * undo, kept only as long as the page is.
 */
import {
  keptPlace,
  movedPlaces,
  type NotePlaces,
  parseNotePlaces,
  placeIn,
  type PlaceNow,
  placeOf,
  withPlace,
} from "@kushi/core/core/note-places/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { createKeptHistories, type KeptHistories } from "@kushi/core/editor/core/index.ts";
import { keepingFor, readJsonSetting } from "../storage/local-settings.ts";

export type LeftNotes = {
  readonly histories: Pick<KeptHistories, "keep" | "take">;
  /** Where the note at `path` was left, in the lines it has now; undefined when it was at its start, or never open here. */
  readonly placeIn: (path: NotePath, lines: readonly string[]) => PlaceNow | undefined;
  /** The note at `path`, of `lines`, is left at `place`. */
  readonly left: (path: NotePath, place: PlaceNow, lines: readonly string[]) => void;
  /** Kushi moved or renamed files, each from a path to another. */
  readonly moved: (moves: ReadonlyMap<NotePath, NotePath>) => void;
  /** The file at `path` was deleted. */
  readonly forget: (path: NotePath) => void;
};

/** By the vault's name, as all this device keeps of a vault is (recent-notes.ts). */
const storageKey = (vaultName: string) => `kushi-note-places:${vaultName}`;

export const createLeftNotes = (vaultName: string): LeftNotes => {
  const histories = createKeptHistories();
  const { write } = keepingFor(vaultName, storageKey(vaultName), "device");
  /** As last written here, for when nothing can be stored. */
  let last: NotePlaces = [];
  /** Read each time: another window may have left notes since. */
  const places = (): NotePlaces => {
    const stored = readJsonSetting(storageKey(vaultName));
    return stored === undefined ? last : parseNotePlaces(stored);
  };
  const update = (next: (places: NotePlaces) => NotePlaces) => {
    const before = places();
    const after = next(before);
    if (after === before) return;
    last = after;
    write(JSON.stringify(after));
  };
  return {
    histories,
    placeIn: (path, lines) => {
      const place = placeOf(places(), path);
      return place && placeIn(place, lines);
    },
    left: (path, place, lines) => update((now) => withPlace(now, path, keptPlace(place, lines))),
    moved: (moves) => {
      histories.moved(moves);
      update((now) => movedPlaces(now, moves));
    },
    forget: (path) => {
      histories.forget(path);
      update((now) => withPlace(now, path, undefined));
    },
  };
};
