import { isCanvas, splitExtension, withoutNoteExtension } from "../vault/note-path.ts";
import { COPY_MARK, type CopyMark } from "./copy-mark.ts";

const twoDigits = (value: number): string => String(value).padStart(2, "0");

/** `MM-DD HH.mm` in the computer's local time: when a copy was made, in its name. */
export const stampOf = (at: Date): string =>
  `${twoDigits(at.getMonth() + 1)}-${twoDigits(at.getDate())} ` +
  `${twoDigits(at.getHours())}.${twoDigits(at.getMinutes())}`;

/** What comes before and after the mark in the name of a conflict copy: a canvas's copy is a canvas too. */
const partsOf = (name: string): readonly [string, string] =>
  isCanvas(name) ? splitExtension(name) : [withoutNoteExtension(name), ".md"];

/** What a new conflict copy is named after: the time it is made, and the app's words. */
export type CopyNaming = { readonly at: Date; readonly copyMark: CopyMark };

/**
 * The file name of a conflict copy (GLOSSARY: 衝突副本) of the note named
 * `noteName` (`散步.md`): `散步（Kushi 衝突 12-10 09.05）.md`, or in English
 * `散步 (Kushi conflict 12-10 09.05).md`; of a canvas (`散步.canvas`), the
 * same with its own extension. Whatever the language, the mark has the form
 * `isConflictCopyName` knows, which the check of the translations sees to.
 * When that name is in `taken`, a number goes after the time, counting up
 * from 2, so an earlier copy is never written over.
 */
export const conflictCopyName = (
  noteName: string,
  { at, copyMark }: CopyNaming,
  taken: ReadonlySet<string>,
): string => {
  const [base, extension] = partsOf(noteName);
  const stamp = stampOf(at);
  const named = (count: number) =>
    `${base}${copyMark(count === 1 ? stamp : `${stamp} ${count}`)}${extension}`;
  let count = 1;
  while (taken.has(named(count))) count += 1;
  return named(count);
};

/** Whether `name` is that of a conflict copy of the note named `noteName`, whenever made and in any language. */
export const isConflictCopyName = (name: string, noteName: string): boolean => {
  const [base, extension] = partsOf(noteName);
  return (
    name.startsWith(base) &&
    name.endsWith(extension) &&
    COPY_MARK.test(name.slice(base.length, -extension.length))
  );
};
