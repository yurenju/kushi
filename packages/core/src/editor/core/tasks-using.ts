import type { VaultFiles } from "../../core/links/index.ts";
import {
  type MainNotes,
  type Task,
  taskOfMainNote,
  type TasksFile,
} from "../../core/tasks/index.ts";
import { nfc, type NotePath } from "../../core/vault/index.ts";
import { linksToAny } from "./linking-notes.ts";
import { DESCRIPTION_AT } from "./task-description.ts";

/**
 * What a task loses with files deleted, the worst first: `folder`, the folder
 * it is linked to (連結目錄); `folderInside`, that too, inside the one deleted;
 * `mainNote`, its main note (主筆記) alone; `links`, what its description (說明) links to.
 */
const LOSSES = ["folder", "folderInside", "mainNote", "links"] as const;

export type TaskLoss = (typeof LOSSES)[number];

/** A task that uses what is about to be deleted, and the worst it loses by that. */
export type TaskUsing = { readonly task: Task; readonly loses: TaskLoss };

/** What is about to be deleted. */
export type Deleting = {
  /** The files that would go. */
  readonly targets: ReadonlySet<NotePath>;
  /** The folder that would, with them in it; undefined for a file alone. */
  readonly folder: NotePath | undefined;
};

/**
 * The tasks of `file` that use what is about to be deleted, once each, by
 * what they lose, the worst first, and of those the ones still to do first.
 * No deleted task counts; a done or cancelled one does.
 */
export const tasksUsing = (
  file: TasksFile,
  vault: { readonly files: VaultFiles; readonly mainNotes: MainNotes },
  { targets, folder }: Deleting,
): readonly TaskUsing[] => {
  const deleted = folder === undefined ? undefined : nfc(folder);
  // A folder that goes takes the main note of no other.
  const itsNote = new Set(
    deleted === undefined
      ? [...targets].map((path) => taskOfMainNote(file, path, vault.mainNotes)?.id)
      : [],
  );
  const lossOf = (task: Task): TaskLoss | undefined => {
    if (task.folder !== null && deleted !== undefined) {
      const linked = nfc(task.folder);
      if (linked === deleted) return "folder";
      if (linked.startsWith(`${deleted}/`)) return "folderInside";
    }
    if (itsNote.has(task.id)) return "mainNote";
    const description = { path: DESCRIPTION_AT, text: task.description };
    return linksToAny(vault.files, description, targets) ? "links" : undefined;
  };
  const using = file.tasks.flatMap((task) => {
    const loses = task.deleted ? undefined : lossOf(task);
    return loses === undefined ? [] : [{ task, loses }];
  });
  const rank = ({ task, loses }: TaskUsing) =>
    LOSSES.indexOf(loses) * 2 + (task.status === "open" ? 0 : 1);
  return using.toSorted((a, b) => rank(a) - rank(b));
};
