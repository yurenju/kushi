import { createContext, useContext, useSyncExternalStore } from "react";
import { type VaultFiles, withTaskTitles } from "@kushi/core/core/links/index.ts";
import {
  emptyTasksFile,
  linkedTasksIn,
  type MainNotes,
  mainNotesIn,
  mainNoteTitlesIn,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { VaultListing } from "../vault/vault-listing.ts";
import type { TaskStore } from "./task-store.ts";

/**
 * What the main notes (主筆記) of the open vault are called where notes are
 * listed: by their tasks' titles, `README` telling nothing. The one place
 * that is worked out, for the note list, what is searched by name and the
 * link suggestions.
 */
export type MainNoteTitles = {
  /** The title of each main note by its path: the same map until one of them changes. */
  readonly titles: () => ReadonlyMap<NotePath, string>;
  /**
   * The files as last listed, for finding them by name: main notes by their
   * titles, and by README. The same until the vault is listed again or a
   * title changes, so what is made to search them lasts as long.
   */
  readonly files: () => VaultFiles | undefined;
  /** Calls `listener` each time `titles` or `files` changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
};

const sameTitles = (a: ReadonlyMap<NotePath, string>, b: ReadonlyMap<NotePath, string>): boolean =>
  a.size === b.size && [...a].every(([path, title]) => b.get(path) === title);

export const createMainNoteTitles = (options: {
  readonly store: Pick<TaskStore, "getSnapshot" | "subscribe">;
  readonly listing: Pick<VaultListing, "files" | "subscribe">;
}): MainNoteTitles => {
  const { store, listing } = options;
  /** What was last worked out, and of what. */
  let last: {
    readonly tasks: TasksFile;
    readonly listed: VaultFiles | undefined;
    readonly notes: MainNotes;
    readonly titles: ReadonlyMap<NotePath, string>;
    readonly files: VaultFiles | undefined;
  } = {
    tasks: emptyTasksFile,
    listed: undefined,
    notes: mainNotesIn([]),
    titles: new Map(),
    files: undefined,
  };
  const now = () => {
    const tasks = store.getSnapshot().file;
    const listed = listing.files();
    const isListed = listed === last.listed;
    if (isListed && tasks === last.tasks) return last;
    const notes = isListed
      ? last.notes
      : mainNotesIn((listed?.targets ?? []).map(({ path }) => path));
    const found = mainNoteTitlesIn(linkedTasksIn(tasks), notes);
    const titles = sameTitles(found, last.titles) ? last.titles : found;
    const files =
      isListed && titles === last.titles
        ? last.files
        : listed === undefined
          ? undefined
          : withTaskTitles(listed, titles);
    last = { tasks, listed, notes, titles, files };
    return last;
  };
  return {
    titles: () => now().titles,
    files: () => now().files,
    subscribe: (listener) => {
      let told = now().files;
      const tell = () => {
        // A title is only of a file listed: what changes the one changes the other.
        const { files } = now();
        if (files === told) return;
        told = files;
        listener();
      };
      const stops = [store.subscribe(tell), listing.subscribe(tell)];
      return () => {
        for (const stop of stops) stop();
      };
    },
  };
};

/** The root route provides it along with the open vault. */
export const MainNoteTitlesContext = createContext<MainNoteTitles | undefined>(undefined);

export const useMainNoteTitles = (): MainNoteTitles =>
  useContext(MainNoteTitlesContext) ?? panic("useMainNoteTitles outside an open vault");

/** The title of each main note, by its path, as they are now. */
export const useTitlesNow = (): ReadonlyMap<NotePath, string> => {
  const { subscribe, titles } = useMainNoteTitles();
  return useSyncExternalStore(subscribe, titles);
};
