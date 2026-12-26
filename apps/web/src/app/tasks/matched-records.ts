/**
 * What each task line (任務行) and its task last both said, note by note,
 * kept in localStorage for each vault: when a note is opened again, it tells
 * which of the two changed meanwhile (`alignTaskLines`). It is this device's
 * alone. Without it a line follows its task, so losing it loses nothing but
 * what another program wrote in a line since.
 */
import { createContext, useContext } from "react";
import { type NotePath, movedAlong, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { matchedIn, type Matched, type MatchedTask } from "@kushi/core/editor/core/index.ts";
import { isRecord } from "@kushi/core/lib/record/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { isConflictCopyPath } from "@kushi/core/sync/index.ts";
import { readJsonSetting, writeOfVault } from "../storage/local-settings.ts";
import type { VaultListing } from "../vault/vault-listing.ts";
import type { TaskStore } from "./task-store.ts";

/** How many notes are remembered; past this the one saved longest ago is dropped. */
const NOTES_KEPT = 1000;

export type MatchedRecords = {
  /** What is known to have matched in the note at `path`, which holds `text`. */
  readonly of: (path: NotePath, text: string) => Promise<Matched>;
  /**
   * The file of the note at `path` holds `text`, read from it or written to
   * it. What its lines and the tasks both say is kept once the tasks are
   * written too: were only one of them, the other would later look like the
   * one that changed.
   */
  readonly noteSaved: (path: NotePath, text: string) => void;
  /** Kushi itself kept what was not saved to the note at `path` in `copy`: what is known of the note's file stays true. */
  readonly keptInCopy: (path: NotePath, copy: NotePath) => void;
  /** Files or folders were moved. */
  readonly moved: (moves: Iterable<readonly [from: NotePath, to: NotePath]>) => void;
};

/** What is kept of one note. */
type NoteRecord = {
  readonly matched: Matched;
  /** The note's conflict copies (衝突副本) there were: a new one tells that the file was replaced. */
  readonly copies: readonly string[];
};

const storageKey = (vaultName: string) => `kushi-matched-task-lines:${vaultName}`;

const taskIn = (value: unknown): MatchedTask | undefined => {
  if (!isRecord(value) || typeof value["title"] !== "string") return undefined;
  if (!Array.isArray(value["known"])) return undefined;
  const { title, status } = value;
  const known = value["known"].filter((id) => typeof id === "string");
  return status === "open" || status === "done" || status === "cancelled"
    ? { title, status, known }
    : undefined;
};

/** The notes in what was stored, whatever is not as it should be left out. */
const recordsIn = (stored: unknown): Map<string, NoteRecord> => {
  const notes = isRecord(stored) ? Object.entries(stored) : [];
  return new Map(
    notes.flatMap(([path, note]) => {
      if (!isRecord(note) || !isRecord(note["tasks"]) || !Array.isArray(note["copies"])) return [];
      const matched = Object.entries(note["tasks"]).flatMap(
        ([id, value]): [string, MatchedTask][] => {
          const said = taskIn(value);
          return said === undefined ? [] : [[id, said]];
        },
      );
      const copies = note["copies"].filter((copy) => typeof copy === "string");
      return [[path, { matched: new Map(matched), copies }] as const];
    }),
  );
};

const sameMatched = (a: Matched, b: Matched): boolean =>
  a.size === b.size &&
  [...a].every(([id, { title, status, known }]) => {
    const other = b.get(id);
    return (
      other?.title === title &&
      other.status === status &&
      other.known.length === known.length &&
      other.known.every((change, index) => change === known[index])
    );
  });

export const createMatchedRecords = (options: {
  readonly vaultName: string;
  readonly store: TaskStore;
  readonly listing: Pick<VaultListing, "files" | "settled" | "provisional" | "firstEnded">;
}): MatchedRecords => {
  const { store, listing } = options;
  const key = storageKey(options.vaultName);
  /** Read anew each time: other tabs write it too. */
  const load = () => recordsIn(readJsonSetting(key));
  const keep = (records: ReadonlyMap<string, NoteRecord>) => {
    const last = [...records]
      .slice(-NOTES_KEPT)
      .map(([path, { matched, copies }]) => [path, { tasks: Object.fromEntries(matched), copies }]);
    writeOfVault(options.vaultName, key, JSON.stringify(Object.fromEntries(last)));
  };
  const listed = () => (listing.provisional() ? undefined : listing.files());
  const copiesOf = (path: NotePath): readonly string[] =>
    listed()?.targets.flatMap(({ path: other }) =>
      isConflictCopyPath(other, path) ? [other] : [],
    ) ?? [];

  /** Whether the sync kept both versions of the note at `path` since: the file is the other device's now. */
  const isReplaced = (path: NotePath, { copies }: NoteRecord): boolean =>
    copiesOf(path).some((copy) => !copies.includes(copy));

  /** The text each note's file has, until what its lines say is what the tasks do. */
  const inFiles = new Map<NotePath, string>();
  /** Keeps what the files and the tasks both say; of the note at `justSeen`, its file was seen now. */
  const keepMatched = (justSeen?: NotePath) => {
    const { file, off } = store.getSnapshot();
    // Until the files there are known, an old conflict copy would look new later on.
    if (off !== undefined || inFiles.size === 0 || listed() === undefined) return;
    const tasks = file.tasks.filter(({ id }) => store.isSaved(id));
    const unsaved = file.tasks.flatMap(({ id }) => (store.isSaved(id) ? [] : [id]));
    const records = load();
    let changed = false;
    for (const [path, text] of inFiles) {
      const known = records.get(path);
      const replaced = known !== undefined && isReplaced(path, known);
      if (replaced && path !== justSeen) {
        // The file is not what was seen of it: known again once it is.
        inFiles.delete(path);
        records.delete(path);
        changed = true;
        continue;
      }
      const before = replaced ? undefined : known;
      const { matched, all } = matchedIn(text, { ...file, tasks }, before?.matched ?? new Map());
      if (all && !unsaved.some((id) => text.includes(`^${id}`))) inFiles.delete(path);
      if (!replaced && sameMatched(matched, before?.matched ?? new Map())) continue;
      changed = true;
      // At the end: the last saved.
      records.delete(path);
      if (matched.size > 0) {
        records.set(path, { matched, copies: copiesOf(path) });
      }
    }
    if (changed) keep(records);
  };
  store.subscribe(() => keepMatched());
  void listing.firstEnded.then(() => keepMatched());

  return {
    of: async (path, text) => {
      const records = load();
      if (records.size === 0) return new Map();
      // The sync that kept both versions of a note has the vault listed again.
      await listing.settled();
      const known = records.get(path);
      if (known !== undefined) {
        if (!isReplaced(path, known)) return known.matched;
        const now = load();
        now.delete(path);
        keep(now);
        return new Map();
      }
      // Moved outside Kushi, the note is known by where it was.
      const files = listed();
      if (files === undefined) return new Map();
      const there = new Set<string>(files.targets.map((target) => target.path));
      const gone = [...records].filter(
        ([was, { matched }]) =>
          !there.has(was) && [...matched.keys()].some((id) => text.includes(`^${id}`)),
      );
      // Of several, none tells which this one was.
      const [[, was] = []] = gone;
      return gone.length === 1 && was !== undefined ? was.matched : new Map();
    },
    noteSaved: (path, text) => {
      inFiles.set(path, text);
      keepMatched(path);
    },
    keptInCopy: (path, copy) => {
      const records = load();
      const known = records.get(path);
      if (known === undefined) return;
      keep(records.set(path, { ...known, copies: [...known.copies, copy] }));
    },
    moved: (moves) => {
      const all = [...moves];
      const to = (path: NotePath): NotePath =>
        all.reduce((at, [from, there]) => movedAlong(at, from, there), path);
      for (const [path, text] of [...inFiles]) {
        inFiles.delete(path);
        inFiles.set(to(path), text);
      }
      const moved = (raw: string): string => {
        const path = parseNotePath(raw);
        return path._tag === "Ok" ? to(path.value) : raw;
      };
      const records = load();
      if (records.size === 0) return;
      keep(
        new Map(
          [...records].map(([raw, record]) => {
            const copies = record.copies.map(moved);
            return [moved(raw), { ...record, copies }];
          }),
        ),
      );
    },
  };
};

/** The root route provides it along with the open vault. */
export const MatchedRecordsContext = createContext<MatchedRecords | undefined>(undefined);

export const useMatchedRecords = (): MatchedRecords =>
  useContext(MatchedRecordsContext) ?? panic("useMatchedRecords outside an open vault");
