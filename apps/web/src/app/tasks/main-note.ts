import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  isMainNoteName,
  mainNotesIn,
  type Task,
  taskOfMainNote,
} from "@kushi/core/core/tasks/index.ts";
import { folderOf, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { type TasksOff, useTasks, useTaskStore } from "./task-store.ts";

/** Whose main note (主筆記) a note is. */
export type MainNoteOf =
  /** An ordinary note. */
  | { readonly _tag: "None" }
  /** It is called as one, and the tasks are not read yet. */
  | { readonly _tag: "NotKnown" }
  /** It is called as one, and the tasks file is there but cannot be read: nothing tells whose it is. */
  | { readonly _tag: "Unreadable"; readonly off: TasksOff }
  | { readonly _tag: "Of"; readonly task: Task };

/** Whose main note the note at `path` is; the tasks are read for it when it may be one. */
export const useMainNoteOf = (path: NotePath | undefined): MainNoteOf => {
  const store = useTaskStore();
  const { file, off } = useTasks();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const candidate =
    path !== undefined && folderOf(path) !== undefined && isMainNoteName(nameOf(path))
      ? path
      : undefined;
  const mayBe = candidate !== undefined;
  const notes = useMemo(
    () => mainNotesIn(mayBe ? (files ?? []).map((one) => one.path) : []),
    [files, mayBe],
  );
  useEffect(() => {
    if (mayBe) void store.read();
  }, [store, mayBe]);
  if (candidate === undefined) return { _tag: "None" };
  if (off?._tag === "NotRead") return { _tag: "NotKnown" };
  const isUnreadable =
    off?._tag === "UnreadableTasksFile" ||
    (off?._tag === "NewerTasksFile" && off.file === undefined);
  if (isUnreadable) return { _tag: "Unreadable", off };
  const task = taskOfMainNote(file, candidate, notes);
  return task === undefined ? { _tag: "None" } : { _tag: "Of", task };
};

/** While the note at `path` is a main note, has the browser's tab say its task's title and the folder; any other has the app's name. */
export const useTabTitle = (path: NotePath | undefined, mainNoteOf: MainNoteOf): void => {
  const folder = path === undefined ? undefined : folderOf(path);
  const title =
    mainNoteOf._tag === "Of" && folder !== undefined
      ? `${mainNoteOf.task.title} · ${folder}`
      : undefined;
  useEffect(() => {
    if (title === undefined) return undefined;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
};
