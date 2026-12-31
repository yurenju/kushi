import { createContext, useContext, useSyncExternalStore } from "react";
import { dailyNotesAmong, dayNamed, dayOfDailyNote } from "@kushi/core/core/daily-notes/index.ts";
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
   * that is what it is called at once, until one of these is called: `done`
   * once the note is written and was read again, `putBack` when it could not
   * be, which has it called as before.
   */
  readonly titling: (
    path: NotePath,
    title: string,
  ) => { readonly done: () => void; readonly putBack: () => void };
  /** Kushi moved these, files or folders with all in them. */
  readonly moved: (moves: Iterable<readonly [from: NotePath, to: NotePath]>) => void;
};

/** What of the settings says which notes are daily notes. */
type DaysBy = Pick<SettingsShown, "dailyNotesFolder" | "subfolders" | "off">;

/** What a note said for its title, read or typed here, and the last listing started before that. */
type Known = { readonly title: string | undefined; readonly during: number };

const sameTitles = <T>(a: ReadonlyMap<NotePath, T>, b: ReadonlyMap<NotePath, T>): boolean =>
  a.size === b.size && [...a].every(([path, title]) => b.get(path) === title);

export const createNoteTitles = (options: {
  readonly store: Pick<TaskStore, "getSnapshot" | "subscribe">;
  readonly listing: Pick<
    VaultListing,
    "files" | "listings" | "mainNotes" | "provisional" | "subscribe" | "titles" | "writtenSince"
  >;
  readonly openNotes: Pick<OpenNotes, "openPaths" | "subscribe" | "unwrittenText"> & {
    readonly get: (path: NotePath) => Pick<OpenNote, "title"> | undefined;
  };
  readonly settings: Pick<VaultSettings, "subscribe" | "read"> & {
    readonly getSnapshot: () => DaysBy;
  };
}): NoteTitles => {
  const { store, listing, openNotes, settings } = options;
  /**
   * What notes say for their titles, as last read or typed here, until the
   * vault is listed again and tells of them: that is later, and knows what
   * other devices wrote.
   */
  let known: ReadonlyMap<NotePath, Known> = new Map();
  /** What the vault told of them when it was last listed; the same until one of them changes. */
  let told: ReadonlyMap<NotePath, string | null> = listing.titles();
  /** What the note at `path` says for its title, by `here` and else `there`; undefined for nothing, or not known. */
  const saidIn = (here: typeof known, there: typeof told, path: NotePath): string | undefined => {
    const learned = here.get(path);
    return learned === undefined ? (there.get(path) ?? undefined) : learned.title;
  };
  /** Another each time what a note says for its title changes: not when it is only learned again. */
  let said = {};
  /** Takes these for `known` and `told`, looking at `paths` for whether a title changed. */
  const learn = (
    next: { readonly known?: typeof known; readonly told?: typeof told },
    paths: Iterable<NotePath>,
  ) => {
    const { known: here = known, told: there = told } = next;
    for (const path of paths) {
      if (saidIn(here, there, path) === saidIn(known, told, path)) continue;
      said = {};
      break;
    }
    known = here;
    told = there;
  };
  /** Those being given a title where they are listed: not written yet, no listing knows it. */
  const titling = new Set<NotePath>();

  type Made = {
    readonly tasks: TasksFile;
    readonly listed: VaultFiles | undefined;
    readonly said: object;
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
  /** The daily notes among the files as listed, worked out once for them and where the settings have them. */
  let days:
    | (Pick<DaysBy, "dailyNotesFolder" | "subfolders"> & {
        readonly listed: VaultFiles | undefined;
        readonly paths: ReadonlySet<NotePath>;
        readonly notes: ReadonlySet<NotePath>;
      })
    | undefined;
  /** Whether the note at `path` is called by its day: until the settings are read, any that is named by one. */
  const isDaily = (path: NotePath, { off, dailyNotesFolder, subfolders }: DaysBy) => {
    if (dayNamed(path) === undefined) return false;
    if (off?._tag === "NotRead") {
      if (!isAsked) void settings.read();
      isAsked = true;
      return true;
    }
    const listed = listing.files();
    if (
      days?.listed !== listed ||
      days?.dailyNotesFolder !== dailyNotesFolder ||
      days?.subfolders !== subfolders
    ) {
      const paths = listed?.targets.map((target) => target.path) ?? [];
      const notes = dailyNotesAmong(dailyNotesFolder, subfolders, paths);
      days = { listed, dailyNotesFolder, subfolders, paths: new Set(paths), notes };
    }
    if (days.paths.has(path)) return days.notes.has(path);
    // Made since.
    return dayOfDailyNote(path, dailyNotesFolder, subfolders, [...days.notes]) !== undefined;
  };

  const titlesOf = (made: Omit<Made, "titles">): TitlesNow => {
    const { mainNotes } = made;
    const here = known;
    const there = told;
    const own = (path: NotePath) => {
      if (mainNotes.has(path)) return undefined;
      const title = saidIn(here, there, path);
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
      last.said === said
    ) {
      if (last.settings === shown) return last;
    }
    const found =
      last !== undefined && last.listed === listed && last.tasks === tasks
        ? last.mainNotes
        : mainNoteTitlesIn(linkedTasksIn(tasks), listing.mainNotes());
    const mainNotes =
      last !== undefined && sameTitles(found, last.mainNotes) ? last.mainNotes : found;
    const next = { tasks, listed, said, settings: shown, mainNotes };
    const isSame = (before: Made) =>
      before.mainNotes === mainNotes &&
      before.said === said &&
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
  let heard: Pick<Made, "listed" | "titles" | "mainNotes"> | undefined;
  const tell = () => {
    if (listeners.size + filesListeners.size === 0) return;
    const before = heard;
    heard = made();
    if (before?.listed === heard.listed && before?.titles === heard.titles) return;
    for (const listener of listeners) listener();
    if (before?.listed === heard.listed && before?.mainNotes === heard.mainNotes) return;
    for (const listener of filesListeners) listener();
  };

  const know = (path: NotePath, title: string | undefined) => {
    const { started } = listing.listings();
    const before = known.get(path);
    // It says so as of now, whatever a listing begun before this finds.
    if (before?.title === title && before?.during === started) return;
    learn({ known: new Map(known).set(path, { title, during: started }) }, [path]);
  };

  const onListed = () => {
    const listed = listing.files();
    const titles = listing.titles();
    let left = known;
    if (listed !== undefined && !listing.provisional()) {
      const there = new Set(listed.targets.map(({ path }) => path));
      const { shown } = listing.listings();
      const written = listing.writtenSince();
      const isLeft = ([path, { during }]: readonly [NotePath, Known]) =>
        openNotes.get(path) !== undefined ||
        // Gone, one made in its place is another note.
        (there.has(path) &&
          (titles.get(path) === undefined ||
            during >= shown ||
            titling.has(path) ||
            written.has(path) ||
            openNotes.unwrittenText(path) !== undefined));
      left = new Map([...known].filter(isLeft));
    }
    const changed = sameTitles(titles, told)
      ? known.keys()
      : [...told.keys(), ...titles.keys(), ...known.keys()];
    learn({ known: left, told: titles }, changed);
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
    heard ??= made();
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
        [...new Set([...told.keys(), ...known.keys()])].flatMap((path) => {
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
      titling.add(path);
      tell();
      return {
        done: () => titling.delete(path),
        putBack: () => {
          titling.delete(path);
          if (known.get(path)?.title !== title) return;
          const next = new Map(known);
          if (before === undefined) next.delete(path);
          else next.set(path, before);
          learn({ known: next }, [path]);
          tell();
        },
      };
    },
    moved: (moves) => {
      const all = [...moves];
      const to = (path: NotePath) => all.reduce((at, [from, is]) => movedAlong(at, from, is), path);
      said = {};
      known = new Map([...known].map(([path, title]) => [to(path), title]));
      told = new Map([...told].map(([path, title]) => [to(path), title]));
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
