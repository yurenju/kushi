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

/**
 * The daily note (每日筆記) of `day`: the note named by the day, somewhere in
 * `folder`; of several, the first by path. `notes` has the paths of the
 * vault's files, as far as they are known.
 */
export const dailyNoteOn = (
  day: Day,
  folder: NotePath,
  notes: readonly NotePath[],
): NotePath | undefined => {
  const inFolder = `${nfc(folder)}/`;
  return notes
    .filter(
      (each) => dayNamed(each) === day && nfc(each).startsWith(inFolder) && !isInDotEntry(each),
    )
    .reduce<NotePath | undefined>(
      (first, each) => (first === undefined || each < first ? each : first),
      undefined,
    );
};

/** Where the daily note of `day` goes when it is made. */
export const newDailyNote = (day: Day, folder: NotePath): NotePath =>
  childPath(folder, `${day}.md`);

/**
 * The day whose daily note (`dailyNoteOn`) the note at `path` is; undefined
 * for any other note. Undefined `folder` means the vault has no daily notes.
 */
export const dayOfDailyNote = (
  path: NotePath,
  folder: NotePath | undefined,
  notes: readonly NotePath[],
): Day | undefined => {
  const day = dayNamed(path);
  if (day === undefined || folder === undefined) return undefined;
  return dailyNoteOn(day, folder, [path, ...notes]) === path ? day : undefined;
};
