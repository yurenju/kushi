import { useMemo, useSyncExternalStore } from "react";
import {
  linkedTasksIn,
  mainNotesIn,
  type Task,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import { nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useTasks } from "./task-store.ts";

/** Where a task linked to `folder` (連結目錄) stands. */
export type FolderState = { readonly folder: NotePath } & (
  | { readonly _tag: "Opens"; readonly mainNote: NotePath }
  /** The folder is `first`'s: it was linked to it before, on another device (ADR 0023). */
  | { readonly _tag: "Taken"; readonly first: Task }
  /** The vault is not all listed: nothing is to be said to be missing. */
  | { readonly _tag: "NotKnown" }
  | { readonly _tag: "NoFolder" }
  | { readonly _tag: "NoMainNote" }
);

/** Where the folder of a task stands; undefined for a task linked to none. */
export type FolderStates = (task: Task) => FolderState | undefined;

/** The folders the tasks of `file` are linked to, as the vault is listed now. */
export const useFolderStates = (file: TasksFile): FolderStates => {
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribeNoteListFiles, listing.noteListFiles);
  const folders = useSyncExternalStore(listing.subscribeNoteListFiles, listing.folders);
  const isAllListed = useSyncExternalStore(
    listing.subscribeNoteListFiles,
    () => !listing.provisional() && !listing.failed(),
  );
  const notes = useMemo(() => mainNotesIn((files ?? []).map(({ path }) => path)), [files]);
  const known = useMemo(() => new Set((folders ?? []).map(nfc)), [folders]);
  const linked = useMemo(() => linkedTasksIn(file), [file]);
  return ({ id, folder }) => {
    if (folder === null) return undefined;
    const first = linked.linkedTo(folder)[0];
    if (first !== undefined && first.id !== id) return { _tag: "Taken", folder, first };
    const mainNote = notes.of(folder);
    if (mainNote !== undefined) return { _tag: "Opens", folder, mainNote };
    if (!isAllListed) return { _tag: "NotKnown", folder };
    return { _tag: known.has(nfc(folder)) ? "NoMainNote" : "NoFolder", folder };
  };
};

/** `useFolderStates` of the tasks as they are now. */
export const useFolderStatesNow = (): FolderStates => useFolderStates(useTasks().file);
