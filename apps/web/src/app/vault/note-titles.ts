import { createContext, useContext, useSyncExternalStore } from "react";
import { dayNamed, dayOfDailyNote } from "@kushi/core/core/daily-notes/index.ts";
import { type VaultFiles, withTitles } from "@kushi/core/core/links/index.ts";
import { linkedTasksIn, mainNoteTitlesIn, type TasksFile } from "@kushi/core/core/tasks/index.ts";
import { movedAlong, type NotePath } from "@kushi/core/core/vault/index.ts";
import { noteTitleOf } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { SettingsShown, VaultSettings } from "../settings/vault-settings.ts";
import type { TaskStore } from "../tasks/task-store.ts";
import type { OpenNote, OpenNotes } from "./open-notes.ts";
import type { VaultListing } from "./vault-listing.ts";

/** The titles of notes (筆記標題) as they are now, for those not called by their file names. */
export type TitlesNow = {
  /** What the note at `path` is called; undefined when that is its file name. */
  readonly of: (path: NotePath) => string | undefined;
  /** The same, when it is the note's own property `title`, which can be changed there. */
  readonly own: (path: NotePath) => string | undefined;
  /** Whether it is a main note (主筆記), called by its task's title. */
  readonly isMainNote: (path: NotePath) => boolean;
};

/**
 * What the notes of the open vault are called wherever they are shown: a
 * main note (主筆記) by its task's title, `README` telling nothing; any other
 * by its property `title`, once that is known; a daily note (每日筆記), and
 * one with no title, by its file name. The one place that is worked out.
 */
export type NoteTitles = {
  /** The same object until one of them changes. */
  readonly now: () => TitlesNow;
  /** Calls `listener` each time `now` or `files` changes. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * The files as last listed, for finding them by name: those with titles by
   * these, and by their file names. The same until the vault is listed again
   * or a title changes, and worked out only once asked for: a title typed
   * changes with each key.
   */
  readonly files: () => VaultFiles | undefined;
  /**
   * The same as `subscribe`, but not for notes' own titles: for who goes by
   * what the files are, and asks for their titles only once they are shown.
   */
  readonly subscribeFiles: (listener: () => void) => () => void;
  /** The note at `path` was read, and says `text`. What is typed in it here comes before that. */
  readonly noteRead: (path: NotePath, text: string) => void;
  /**
   * The note at `path` is being given the title `title` where it is listed:
   * that is what it is called at once. Returns a function that puts it back,
   * for when it could not be.
   */
  readonly titling: (path: NotePath, title: string) => () => void;
  /** Kushi moved these, files or folders with all in them. */
  readonly moved: (moves: Iterable<readonly [from: NotePath, to: NotePath]>) => void;
};

/** What of the settings says which notes are daily notes. */
type DaysBy = Pick<SettingsShown, "dailyNotesFolder" | "subfolders" | "off">;

const sameTitles = (a: ReadonlyMap<NotePath, string>, b: ReadonlyMap<NotePath, string>): boolean =>
  a.size === b.size && [...a].every(([path, title]) => b.get(path) === title);

export const createNoteTitles = (options: {
  readonly store: Pick<TaskStore, "getSnapshot" | "subscribe">;
  readonly listing: Pick<VaultListing, "files" | "mainNotes" | "provisional" | "subscribe">;
  readonly openNotes: Pick<OpenNotes, "openPaths" | "subscribe" | "unwrittenText"> & {
    readonly get: (path: NotePath) => Pick<OpenNote, "title"> | undefined;
  };
  readonly settings: Pick<VaultSettings, "subscribe" | "read"> & {
    readonly getSnapshot: () => DaysBy;
  };
}): NoteTitles => {
  const { store, listing, openNotes, settings } = options;
  /** What each note says for its title, as last read or typed here; none for one that says nothing. */
  let known: ReadonlyMap<NotePath, string> = new Map();

  type Made = {
    readonly tasks: TasksFile;
    readonly listed: VaultFiles | undefined;
    readonly known: ReadonlyMap<NotePath, string>;
    readonly settings: DaysBy;
    readonly mainNotes: ReadonlyMap<NotePath, string>;
    readonly titles: TitlesNow;
  };
  /** What was last worked out, and of what. */
  let last: Made | undefined;
  /** The files with their titles, made for `last.titles`. */
  let files:
    | {
        readonly listed: VaultFiles | undefined;
        readonly titles: TitlesNow;
        readonly made: VaultFiles | undefined;
      }
    | undefined;

  let isAsked = false;
  /** Whether the note at `path` is called by its day: until the settings are read, any that is named by one. */
  const isDaily = (path: NotePath, { off, dailyNotesFolder, subfolders }: DaysBy) => {
    if (dayNamed(path) === undefined) return false;
    if (off?._tag === "NotRead") {
      if (!isAsked) void settings.read();
      isAsked = true;
      return true;
    }
    const paths = listing.files()?.targets.map((target) => target.path) ?? [];
    return dayOfDailyNote(path, dailyNotesFolder, subfolders, paths) !== undefined;
  };

  const titlesOf = (made: Omit<Made, "titles">): TitlesNow => {
    const { mainNotes } = made;
    const own = (path: NotePath) => {
      if (mainNotes.has(path)) return undefined;
      const title = made.known.get(path);
      return title === undefined || isDaily(path, made.settings) ? undefined : title;
    };
    return {
      own,
      of: (path) => mainNotes.get(path) ?? own(path),
      isMainNote: (path) => mainNotes.has(path),
    };
  };

  const made = (): Made => {
    const tasks = store.getSnapshot().file;
    const listed = listing.files();
    const shown = settings.getSnapshot();
    if (
      last !== undefined &&
      last.listed === listed &&
      last.tasks === tasks &&
      last.known === known
    ) {
      if (last.settings === shown) return last;
    }
    const found =
      last !== undefined && last.listed === listed && last.tasks === tasks
        ? last.mainNotes
        : mainNoteTitlesIn(linkedTasksIn(tasks), listing.mainNotes());
    const mainNotes =
      last !== undefined && sameTitles(found, last.mainNotes) ? last.mainNotes : found;
    const next = { tasks, listed, known, settings: shown, mainNotes };
    const isSame = (before: Made) =>
      before.mainNotes === mainNotes &&
      before.known === known &&
      before.settings.dailyNotesFolder === shown.dailyNotesFolder &&
      before.settings.subfolders === shown.subfolders &&
      (before.settings.off === undefined) === (shown.off === undefined);
    const titles = last !== undefined && isSame(last) ? last.titles : titlesOf(next);
    last = { ...next, titles };
    return last;
  };

  const now = () => made().titles;

  const listeners = new Set<() => void>();
  const filesListeners = new Set<() => void>();
  /** What the two were last told of. */
  let told: Pick<Made, "listed" | "titles" | "mainNotes"> | undefined;
  const tell = () => {
    if (listeners.size + filesListeners.size === 0) return;
    const before = told;
    told = made();
    if (before?.listed === told.listed && before?.titles === told.titles) return;
    for (const listener of listeners) listener();
    if (before?.listed === told.listed && before?.mainNotes === told.mainNotes) return;
    for (const listener of filesListeners) listener();
  };

  const know = (path: NotePath, title: string | undefined) => {
    if (known.get(path) === title) return;
    const next = new Map(known);
    if (title === undefined) next.delete(path);
    else next.set(path, title);
    known = next;
  };

  const onListed = () => {
    const listed = listing.files();
    // Gone, one made in its place is another note.
    if (listed !== undefined && !listing.provisional()) {
      const there = new Set(listed.targets.map(({ path }) => path));
      const isLeft = (path: NotePath) => there.has(path) || openNotes.get(path) !== undefined;
      const left = [...known].filter(([path]) => isLeft(path));
      if (left.length < known.size) known = new Map(left);
    }
    tell();
  };
  const onTyped = () => {
    for (const path of openNotes.openPaths()) know(path, openNotes.get(path)?.title());
    tell();
  };
  // For as long as the vault is open, as all these are.
  store.subscribe(tell);
  settings.subscribe(tell);
  listing.subscribe(onListed);
  openNotes.subscribe(onTyped);

  const addTo = (set: Set<() => void>) => (listener: () => void) => {
    told ??= made();
    set.add(listener);
    return () => set.delete(listener);
  };

  return {
    now,
    subscribe: addTo(listeners),
    subscribeFiles: addTo(filesListeners),
    files: () => {
      const { listed, titles, mainNotes } = made();
      if (files?.listed === listed && files?.titles === titles) return files.made;
      const notes = new Map(
        [...known.keys()].flatMap((path) => {
          const title = titles.own(path);
          return title === undefined ? [] : [[path, title] as const];
        }),
      );
      files = {
        listed,
        titles,
        made: listed && withTitles(listed, { tasks: mainNotes, notes }),
      };
      return files.made;
    },
    noteRead: (path, text) => {
      if (openNotes.get(path) !== undefined || openNotes.unwrittenText(path) !== undefined) return;
      know(path, noteTitleOf(text));
      tell();
    },
    titling: (path, title) => {
      const before = known.get(path);
      know(path, title);
      tell();
      return () => {
        if (known.get(path) !== title) return;
        know(path, before);
        tell();
      };
    },
    moved: (moves) => {
      const all = [...moves];
      const to = (path: NotePath) => all.reduce((at, [from, is]) => movedAlong(at, from, is), path);
      known = new Map([...known].map(([path, title]) => [to(path), title]));
      tell();
    },
  };
};

/** The root route provides it along with the open vault. */
export const NoteTitlesContext = createContext<NoteTitles | undefined>(undefined);

export const useNoteTitles = (): NoteTitles =>
  useContext(NoteTitlesContext) ?? panic("useNoteTitles outside an open vault");

/** What notes are called now, kept current. */
export const useTitlesNow = (): TitlesNow => {
  const { subscribe, now } = useNoteTitles();
  return useSyncExternalStore(subscribe, now);
};

/** What the note at `path` is called, kept current; undefined when that is its file name. */
export const useTitleOf = (path: NotePath | undefined): string | undefined => {
  const { subscribe, now } = useNoteTitles();
  return useSyncExternalStore(subscribe, () => (path === undefined ? undefined : now().of(path)));
};

/** Whether the note at `path` goes by a title of its own, kept current. */
export const useIsTitled = (path: NotePath | undefined): boolean => {
  const { subscribe, now } = useNoteTitles();
  return useSyncExternalStore(subscribe, () => path !== undefined && now().own(path) !== undefined);
};
