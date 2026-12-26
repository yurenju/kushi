import { matchKey } from "../vault/match-key.ts";
import { folderOf, isNote, isWithin, nameOf, nfc, type NotePath } from "../vault/note-path.ts";
import { taskName } from "./tags.ts";
import { compareChanges, type Task, type TasksFile } from "./task.ts";

/** The tasks linked to folders (連結目錄), by the folder. */
export type LinkedTasks = {
  /**
   * The tasks linked to `folder`, no deleted one, by when each was linked to
   * it, in the order changes apply (`compareChanges`). The folder is the
   * first one's: the app links one to only one task, but two devices may
   * have linked it to two, and this is the same on both (ADR 0023).
   */
  readonly linkedTo: (folder: NotePath) => readonly Task[];
  /** Every folder a task is linked to, once each. */
  readonly folders: readonly NotePath[];
};

/** Each task linked to a folder, a deleted one too, by when it was linked to it (`linkedTo`). */
export const linksIn = (
  file: TasksFile,
): readonly { readonly task: Task; readonly folder: NotePath }[] =>
  file.tasks
    .flatMap((task) => {
      const change = task.changes.findLast(({ set }) => set.folder !== undefined);
      return task.folder === null || change === undefined
        ? []
        : [{ task, change, folder: task.folder }];
    })
    .toSorted((a, b) => compareChanges(a.change, b.change) || (a.task.id < b.task.id ? -1 : 1));

export const linkedTasksIn = (file: TasksFile): LinkedTasks => {
  const linked = linksIn(file).filter(({ task }) => !task.deleted);
  const byFolder = Map.groupBy(linked, ({ folder }) => nfc(folder));
  return {
    linkedTo: (folder) => (byFolder.get(nfc(folder)) ?? []).map(({ task }) => task),
    folders: [...byFolder.values()].flatMap(([first]) =>
      first === undefined ? [] : [first.folder],
    ),
  };
};

const MAIN_NOTE = "README.md";

/** What a main note (主筆記) made by Kushi is called; one already there may have it in any case (`isMainNoteName`). */
export const mainNoteName = MAIN_NOTE;

export const isMainNoteName = (name: string): boolean =>
  isNote(name) && name.toLowerCase() === MAIN_NOTE.toLowerCase();

/** The note right in each folder that is a linked folder's main note (主筆記), as it is written there. */
export type MainNotes = { readonly of: (folder: NotePath) => NotePath | undefined };

/** Of `paths`, the vault's files. A folder with several has `README.md`, or else the first by name. */
export const mainNotesIn = (paths: readonly NotePath[]): MainNotes => {
  const notes = new Map<string, NotePath>();
  for (const path of paths) {
    const folder = folderOf(path);
    if (folder === undefined || !isMainNoteName(nameOf(path))) continue;
    const other = notes.get(nfc(folder));
    // `README.md` is before every other of them.
    if (other === undefined || path < other) notes.set(nfc(folder), path);
  }
  return { of: (folder) => notes.get(nfc(folder)) };
};

/** What each main note is listed by, its task's name (`taskName`), by the note's path. */
export const mainNoteTitlesIn = (
  tasks: LinkedTasks,
  notes: MainNotes,
): ReadonlyMap<NotePath, string> =>
  new Map(
    tasks.folders.flatMap((folder) => {
      const note = notes.of(folder);
      const task = tasks.linkedTo(folder)[0];
      return note === undefined || task === undefined ? [] : [[note, taskName(task)] as const];
    }),
  );

/** The task whose main note is at `path`; undefined for any other note. One not among `notes`, just made, counts too. */
export const taskOfMainNote = (
  file: TasksFile,
  path: NotePath,
  notes: MainNotes,
): Task | undefined => {
  const folder = folderOf(path);
  if (folder === undefined || !isMainNoteName(nameOf(path))) return undefined;
  if ((notes.of(folder) ?? path) !== path) return undefined;
  return linkedTasksIn(file).linkedTo(folder)[0];
};

const inLineEndsOf = (note: string, text: string): string =>
  text.replaceAll(/\r?\n/g, note.includes("\r\n") ? "\r\n" : "\n");

/** Whether `note` ends with `description`, on lines of its own, as `withDescription` leaves it. */
export const descriptionWithin = (note: string, description: string): boolean => {
  const [text, wanted] = [note.trimEnd(), inLineEndsOf(note, description).trimEnd()];
  return text === wanted || text.endsWith(`\n${wanted}`);
};

/**
 * `note`, a main note's text, with `description` at its end, a blank line
 * between: only ever added to. As it is when that is there already, from a
 * try before, say.
 */
export const withDescription = (note: string, description: string): string => {
  if (description.trim() === "" || descriptionWithin(note, description)) return note;
  const end = inLineEndsOf(note, "\n");
  const text = `${inLineEndsOf(note, description).replace(/(\r?\n)+$/, "")}${end}`;
  if (note.trim() === "") return text;
  const gap = note.endsWith(`${end}${end}`) ? "" : note.endsWith(end) ? end : `${end}${end}`;
  return `${note}${gap}${text}`;
};

/** `note` without `description` at its end, when `withDescription` left it there: what was before it, and as it is otherwise. */
export const withoutDescription = (note: string, description: string): string => {
  if (description.trim() === "" || !descriptionWithin(note, description)) return note;
  return note.trimEnd().slice(0, -inLineEndsOf(note, description).trimEnd().length);
};

/** What Windows, macOS or a Kushi server may refuse in a name, and what a link to a note in the folder could not have (`#`, `^`, `[`, `]`). */
// oxlint-disable-next-line no-control-regex -- these are what it takes out.
const NOT_IN_NAMES = /[/\\:*?"<>|#^[\]\u0000-\u0008\u000b-\u001f\u007f]/g;
/** In characters: four bytes each at most, that and a number are within the 255 most file systems take. */
const LONGEST_NAME = 60;

/** What a new folder for the task `title` is called: that, but for `NOT_IN_NAMES`, or `untitled` when nothing is left, and a number when it is `taken`. */
export const folderNameFor = (
  title: string,
  taken: readonly string[],
  untitled: string,
): string => {
  const usable = title
    .replaceAll(/\s/g, " ")
    .replaceAll(NOT_IN_NAMES, "")
    .replace(/^[. ]+/, "");
  const cleaned = Array.from(usable)
    .slice(0, LONGEST_NAME)
    .join("")
    .replace(/[. ]+$/, "");
  const name = cleaned === "" ? untitled : cleaned;
  const keys = new Set(taken.map(matchKey));
  for (let number = 1; ; number += 1) {
    const numbered = number === 1 ? name : `${name} ${number}`;
    if (!keys.has(matchKey(numbered))) return numbered;
  }
};

/** The files in the folder of the main note at `mainNote`, at every depth, but that note: 目錄裡的檔案, the last modified first. */
export const otherFilesIn = <
  File extends { readonly path: NotePath; readonly modifiedAt?: number | undefined },
>(
  mainNote: NotePath,
  files: readonly File[],
): readonly File[] => {
  const folder = folderOf(mainNote);
  return files
    .filter(({ path }) => path !== mainNote && folder !== undefined && isWithin(path, folder))
    .toSorted((a, b) => (b.modifiedAt ?? -Infinity) - (a.modifiedAt ?? -Infinity) || 0);
};
