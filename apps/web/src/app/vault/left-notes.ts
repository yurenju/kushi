/**
 * What there is to come back to of the notes left: where the person was in
 * each (記得位置) and what of it was folded (收合), kept on this device per
 * vault, and what they can still undo, kept only as long as the page is.
 */
import {
  type Kept,
  type KeptFolds,
  keptOf,
  keptPlace,
  movedKept,
  parseNoteFolds,
  parseNotePlaces,
  parseTaskFolds,
  placeIn,
  type PlaceNow,
  withKept,
} from "@kushi/core/core/note-places/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import {
  createKeptHistories,
  type KeptHistories,
  linkReplacements,
  type MovePlan,
} from "@kushi/core/editor/core/index.ts";
import { keepingFor } from "../storage/local-settings.ts";

/** What was folded in each note, by its path, or in each task's description, by the task's id. */
export type LeftFolds<Key extends string> = {
  readonly of: (key: Key) => KeptFolds | undefined;
  /** The one at `key` is left with `folds`. */
  readonly left: (key: Key, folds: KeptFolds) => void;
};

export type LeftNotes = {
  readonly histories: Pick<KeptHistories, "keep" | "take" | "addOutsideStep" | "putImageBack">;
  /** Where the note at `path` was left, in the lines it has now; undefined when it was at its start, or never open here. */
  readonly placeIn: (path: NotePath, lines: readonly string[]) => PlaceNow | undefined;
  /** The note at `path`, of `lines`, is left at `place`. */
  readonly left: (path: NotePath, place: PlaceNow, lines: readonly string[]) => void;
  readonly folds: LeftFolds<NotePath>;
  /** Of the descriptions that are no note's text. */
  readonly descriptionFolds: LeftFolds<string>;
  /**
   * Links were rewritten for `plan`: what can still be undone in the notes
   * left follows, each at its path before it. Told before `moved`.
   */
  readonly linksMoved: (plan: MovePlan) => void;
  /** Kushi moved or renamed files, each from a path to another. */
  readonly moved: (moves: ReadonlyMap<NotePath, NotePath>) => void;
  /** The file at `path` was deleted. */
  readonly forget: (path: NotePath) => void;
};

export const createLeftNotes = (vaultName: string): LeftNotes => {
  const histories = createKeptHistories();
  /** What is kept as `what`, by the vault's name, as all this device keeps of a vault is (recent-notes.ts). */
  const keeping = <Key extends string, Value>(
    what: string,
    parse: (stored: unknown) => Kept<Key, Value>,
  ) => {
    const kept = keepingFor(vaultName, `kushi-${what}:${vaultName}`, "device");
    const now = () => parse(kept.readJson());
    const update = (next: (before: Kept<Key, Value>) => Kept<Key, Value>) => {
      const before = now();
      const after = next(before);
      if (after !== before) kept.write(JSON.stringify(after));
    };
    return {
      of: (key: Key) => keptOf(now(), key),
      set: (key: Key, value: Value | undefined) => update((before) => withKept(before, key, value)),
      update,
    };
  };
  const places = keeping("note-places", parseNotePlaces);
  const folds = keeping("note-folds", parseNoteFolds);
  const descriptions = keeping("description-folds", parseTaskFolds);
  /** With nothing folded there is nothing to keep. */
  const orNone = (left: KeptFolds) => (left.length === 0 ? undefined : left);
  return {
    histories,
    placeIn: (path, lines) => {
      const place = places.of(path);
      return place && placeIn(place, lines);
    },
    left: (path, place, lines) => places.set(path, keptPlace(place, lines)),
    folds: { of: folds.of, left: (path, left) => folds.set(path, orNone(left)) },
    descriptionFolds: {
      of: descriptions.of,
      left: (id, left) => descriptions.set(id, orNone(left)),
    },
    linksMoved: (plan) =>
      histories.relinked((path) => (text) => linkReplacements(plan, path, text)),
    moved: (moves) => {
      histories.moved(moves);
      places.update((before) => movedKept(before, moves));
      folds.update((before) => movedKept(before, moves));
    },
    forget: (path) => {
      histories.forget(path);
      places.set(path, undefined);
      folds.set(path, undefined);
    },
  };
};
