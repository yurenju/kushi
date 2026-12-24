import { type Day, isDay } from "../tasks/index.ts";
import {
  isInDotEntry,
  isNote,
  nameOf,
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

/** One way to write each letter: a Mac may list が as two, and the folder may be set from there. */
const nfc = (path: NotePath): string => path.normalize("NFC");

/**
 * The day whose daily note (每日筆記) the note at `path` is: one named by its
 * day, somewhere in `folder`. Of several for one day only the first by path
 * is. `notes` has the paths of the vault's files, as far as they are known;
 * undefined `folder` means the vault has no daily notes.
 */
export const dayOfDailyNote = (
  path: NotePath,
  folder: NotePath | undefined,
  notes: readonly NotePath[],
): Day | undefined => {
  const isIn = (each: NotePath) =>
    folder !== undefined &&
    isNote(each) &&
    nfc(each).startsWith(`${nfc(folder)}/`) &&
    !isInDotEntry(each);
  const day = dayNamed(path);
  if (day === undefined || !isIn(path)) return undefined;
  const name = nameOf(path);
  return notes.some((each) => each < path && nameOf(each) === name && isIn(each)) ? undefined : day;
};
