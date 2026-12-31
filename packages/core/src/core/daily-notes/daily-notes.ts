import { type Day, isDay } from "../tasks/index.ts";
import {
  childPath,
  isInDotEntry,
  nameOf,
  nfc,
  type NotePath,
  withoutNoteExtension,
} from "../vault/index.ts";

/** The day a note's file name is (`2026-12-23.md`), wherever the note is; undefined for any other name. */
export const dayNamed = (path: NotePath): Day | undefined => {
  const name = nameOf(path);
  const day = withoutNoteExtension(name);
  // Exactly so: `2026-12-23.MD` is a note, but not that day's.
  return isDay(day) && name === `${day}.md` ? day : undefined;
};

/** The folders new daily notes go into below the one set: none, one for each year, or for each month too. */
export const DAILY_NOTES_SUBFOLDERS = ["none", "year", "month"] as const;
export type DailyNotesSubfolders = (typeof DAILY_NOTES_SUBFOLDERS)[number];

/** Where the daily note of `day` goes when it is made: `日記/2026/2026-12/2026-12-23.md` for `month`; as if in the root without a folder. */
export const newDailyNote = (
  day: Day,
  folder: NotePath | undefined,
  subfolders: DailyNotesSubfolders,
): NotePath => {
  const year = day.slice(0, 4);
  const names = { none: [], year: [year], month: [year, day.slice(0, 7)] }[subfolders];
  return childPath(names.reduce<NotePath | undefined>(childPath, folder), `${day}.md`);
};

/** Whether a note named by a day is in `folder`, however deep, where the vault's daily notes are. */
const isDailyNoteIn = (folder: NotePath, note: NotePath): boolean =>
  nfc(note).startsWith(`${nfc(folder)}/`) && !isInDotEntry(note);

/** Every day that has a daily note in `folder`, by the paths of the vault's files. */
export const daysWithNotes = (folder: NotePath, notes: readonly NotePath[]): ReadonlySet<Day> =>
  new Set(
    notes.flatMap((each) => {
      const day = dayNamed(each);
      return day !== undefined && isDailyNoteIn(folder, each) ? [day] : [];
    }),
  );

/**
 * The daily note (每日筆記) of `day`: the note named by the day, somewhere in
 * `folder`; of several, the one where a new one would go, or else the first
 * by path. `notes` has the paths of the vault's files, as far as they are
 * known.
 */
export const dailyNoteOn = (
  day: Day,
  folder: NotePath,
  subfolders: DailyNotesSubfolders,
  notes: readonly NotePath[],
): NotePath | undefined => {
  const byRule = nfc(newDailyNote(day, folder, subfolders));
  const those = notes.filter((each) => dayNamed(each) === day && isDailyNoteIn(folder, each));
  return (
    those.find((each) => nfc(each) === byRule) ??
    those.reduce<NotePath | undefined>(
      (first, each) => (first === undefined || each < first ? each : first),
      undefined,
    )
  );
};

/**
 * The day whose daily note (`dailyNoteOn`) the note at `path` is; undefined
 * for any other note. Undefined `folder` means the vault has no daily notes.
 */
export const dayOfDailyNote = (
  path: NotePath,
  folder: NotePath | undefined,
  subfolders: DailyNotesSubfolders,
  notes: readonly NotePath[],
): Day | undefined => {
  const day = dayNamed(path);
  if (day === undefined || folder === undefined) return undefined;
  return dailyNoteOn(day, folder, subfolders, [path, ...notes]) === path ? day : undefined;
};

/** The daily notes (`dailyNoteOn`) among `notes`, one for each day at most: `dayOfDailyNote` for all of them at once. */
export const dailyNotesAmong = (
  folder: NotePath | undefined,
  subfolders: DailyNotesSubfolders,
  notes: readonly NotePath[],
): ReadonlySet<NotePath> => {
  const byDay = new Map<Day, NotePath[]>();
  if (folder === undefined) return new Set();
  for (const path of notes) {
    const day = dayNamed(path);
    if (day === undefined) continue;
    const those = byDay.get(day);
    if (those === undefined) byDay.set(day, [path]);
    else those.push(path);
  }
  return new Set(
    [...byDay].flatMap(([day, those]) => dailyNoteOn(day, folder, subfolders, those) ?? []),
  );
};
