import { createContext, useContext, useSyncExternalStore } from "react";
import {
  addTask,
  changeTask,
  type ChangeStamp,
  cleanTitle,
  type Day,
  emptyTasksFile,
  followFolders,
  NewerTasksFile,
  parseTasksFile,
  reapplyTasks,
  type Task,
  type TaskEdit,
  taskStorePath,
  type TaskStatus,
  type TasksFile,
  UnreadableTasksFile,
  writeTasksFile,
} from "@kushi/core/core/tasks/index.ts";
import { type AutosaveGroup, type Clock, createAutosave } from "@kushi/core/core/saving/index.ts";
import {
  type FileVersion,
  type Moved,
  sameVersion,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import { conflictCopyPath } from "@kushi/core/sync/index.ts";
import type { Notices } from "../notice/notices.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";
import { copyMark } from "../vault/file-names.ts";

/** An edit of the task `id`. */
export type EditOf = {
  readonly id: string;
  readonly edit: TaskEdit;
  readonly movedDescription?: string | undefined;
};

/** Why the tasks cannot be changed now. */
export type TasksOff =
  /** Not read yet. */
  | { readonly _tag: "NotRead" }
  /** The vault could not give the file: offline, say. Never taken for a vault with no tasks. */
  | { readonly _tag: "ReadFailed" }
  /** Written by a newer Kushi; what this one makes of it, if anything, is shown. */
  | NewerTasksFile
  | UnreadableTasksFile;

/** What the task store shows: the tasks, and why they cannot be changed, if so. */
export type TasksShown = {
  readonly file: TasksFile;
  /** Undefined while they can be changed. */
  readonly off: TasksOff | undefined;
  /** The tasks added or changed on this device since the vault was opened, by ID, each as it was after that. */
  readonly changedHere: ReadonlyMap<string, Task>;
};

/**
 * The task store (任務庫) of the open vault, for everything that shows or
 * changes tasks: one reading of the file, one way to write it. A change is
 * shown at once and written about a second later (`createAutosave`). The
 * file is made with the first task, never before.
 */
export type TaskStore = {
  readonly getSnapshot: () => TasksShown;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Reads the file, or reads it again if something else changed it. Resolves once `getSnapshot` tells.
   * With `quiet`, for no one who asked for the tasks: one that cannot be had for now stays not read,
   * so what is typed as a new task meanwhile still waits for it.
   */
  readonly read: (how?: { readonly quiet: boolean }) => Promise<void>;
  /**
   * Adds a task, open and under no other unless told otherwise, and returns its ID. Undefined
   * when it was not added: the title is blank, or the tasks cannot be
   * changed. One added before the file was read waits for it.
   */
  readonly add: (
    title: string,
    day: Day | null,
    more?: { readonly status?: TaskStatus; readonly parent?: string },
  ) => string | undefined;
  /**
   * Edits a task (`changeTask`): title, description, status, day, parent, deleted; `movedDescription`
   * as there. False when the tasks cannot be changed.
   */
  readonly change: (id: string, edit: TaskEdit, movedDescription?: string) => boolean;
  /** `change` for each, together: what one action does to several tasks is shown, and written, at once. */
  readonly changeAll: (edits: readonly EditOf[]) => boolean;
  /**
   * Kushi itself moved or renamed these folders: the tasks linked to one, or
   * to one inside, are linked to where it is now. Only for a move this app made
   * file by file: a Kushi server changes the tasks as it moves. Resolves once
   * that is written; a tasks file that cannot be changed stays as it is.
   */
  readonly moved: (folders: Moved) => Promise<void>;
  /** What is half typed as the title of a new subtask, by the task it would be under: kept only while the vault is open. */
  readonly newSubtasks: Map<string, string>;
  /** The IDs of the tasks being linked to a folder (`useLinkFolder`): not to be edited, as their descriptions are on the move. */
  readonly beingLinked: Set<string>;
  /** Where tasks are being edited, what puts the text typed there so far into the tasks: for what must know of it before that ends. */
  readonly typing: Set<() => void>;
  /** Whether the file has the task `id` as it is here, no change of it waiting to be written. */
  readonly isSaved: (id: string) => boolean;
  /** Writes at once what is not written yet, for the moments that cannot wait. */
  readonly flush: () => Promise<void>;
};

/** How often in a row a save starts over because the file changed again meanwhile. */
const SAVE_ATTEMPTS = 5;

/** How many conflict copies made in the same minute are looked past for a name not taken. */
const COPY_NAMES = 20;

const NOT_SAVED = "tasks-not-saved";
const KEPT_IN_COPY = "tasks-kept-in-copy";

/** What the vault has at the tasks file's path. */
type FileRead =
  | { readonly _tag: "Read"; readonly file: TasksFile; readonly version: FileVersion }
  | { readonly _tag: "NoFile" }
  | { readonly _tag: "Off"; readonly off: TasksOff };

const readFile = async (vault: Vault): Promise<FileRead> =>
  match(await vault.readNote(taskStorePath), {
    Ok: ({ value: { text, version } }): FileRead =>
      match(parseTasksFile(text), {
        Ok: ({ value: file }): FileRead => ({ _tag: "Read", file, version }),
        Err: ({ error }): FileRead => ({ _tag: "Off", off: error }),
      }),
    Err: ({ error }): FileRead =>
      match(error, {
        FileNotFound: (): FileRead => ({ _tag: "NoFile" }),
        NotUtf8: (): FileRead => ({
          _tag: "Off",
          off: new UnreadableTasksFile({ _tag: "NotJson" }),
        }),
        VaultAccessFailed: (): FileRead => ({ _tag: "Off", off: { _tag: "ReadFailed" } }),
      }),
  });

export const createTaskStore = (options: {
  readonly vault: Vault;
  readonly clock: Clock;
  readonly autosaves: AutosaveGroup;
  readonly notices: Notices;
}): TaskStore => {
  const { vault, clock, notices } = options;
  let shown: TasksShown = {
    file: emptyTasksFile,
    off: { _tag: "NotRead" },
    changedHere: new Map(),
  };
  /** The version of the file `shown` goes on from; undefined while there is none. */
  let base: FileVersion | undefined;
  /** The tasks with changes not written yet, as this device has them. */
  const unsaved = new Map<string, Task>();
  let saving: Promise<boolean> | undefined;
  /** The tasks as last shown while they could be changed, those changes in them. */
  let mine: TasksFile = emptyTasksFile;
  const listeners = new Set<() => void>();

  const show = (next: Partial<TasksShown> & Pick<TasksShown, "file">) => {
    shown = { ...shown, ...next };
    for (const listener of listeners) listener();
  };

  /** Whether changes may be made: they may wait for the first read, for nothing else. */
  const changeable = () => shown.off === undefined || shown.off._tag === "NotRead";

  /** Goes on from what was read, with the changes not written yet put into it. */
  const take = (read: FileRead) => {
    switch (read._tag) {
      case "Read":
        base = read.version;
        show({ file: reapplyTasks(read.file, [...unsaved.values()]), off: undefined });
        return;
      case "NoFile":
        base = undefined;
        // Gone while changes wait: all that is known here goes into the new file, not only those.
        show({
          file: reapplyTasks(unsaved.size > 0 && changeable() ? shown.file : emptyTasksFile, [
            ...unsaved.values(),
          ]),
          off: undefined,
        });
        return;
      case "Off":
        // Not readable for now: what was read before is still the best there is to go on from.
        if (read.off._tag === "ReadFailed" && shown.off === undefined) return;
        base = undefined;
        if (changeable()) mine = shown.file;
        show({
          file:
            read.off._tag === "NewerTasksFile" ? (read.off.file ?? emptyTasksFile) : emptyTasksFile,
          off: read.off,
        });
    }
  };

  const read = async (how?: { readonly quiet: boolean }) => {
    // Read again when a save went on meanwhile: what was read may be from before it.
    for (;;) {
      await saving;
      const before = base;
      const now = await readFile(vault);
      if (saving !== undefined || before !== base) continue;
      const seen = shown.off === undefined && now._tag === "Read" ? now.version : undefined;
      const isFailed = now._tag === "Off" && now.off._tag === "ReadFailed";
      if (how?.quiet === true && isFailed && shown.off?._tag === "NotRead") return;
      if (seen !== undefined && base !== undefined && sameVersion(seen, base)) return;
      take(now);
      // The file can be written again: what waited for that is, soon.
      if (unsaved.size > 0 && shown.off === undefined) autosave.changed();
      return;
    }
  };

  /** Writes `text` over the file at `base`, or makes it when there was none. */
  const writeFile = async (text: string): Promise<"written" | "changed" | "failed"> => {
    if (base === undefined) {
      return match(await vault.createNote(taskStorePath, text), {
        Ok: ({ value: { token } }) => {
          base = { token };
          return "written" as const;
        },
        Err: ({ error }) =>
          match(error, {
            AlreadyExists: () => "changed" as const,
            FileNotFound: () => "failed" as const,
            NoteTooLarge: () => "failed" as const,
            VaultAccessFailed: () => "failed" as const,
          }),
      });
    }
    return match(await vault.writeNote(taskStorePath, text, base), {
      Ok: ({ value: { token } }) => {
        base = { token };
        return "written" as const;
      },
      Err: ({ error }) =>
        match(error, {
          ChangedOutside: () => "changed" as const,
          FileNotFound: () => "changed" as const,
          NoteTooLarge: () => "failed" as const,
          VaultAccessFailed: () => "failed" as const,
        }),
    });
  };

  /**
   * Keeps the tasks as they are here, with the changes not written, in a
   * conflict copy (衝突副本): the file was changed by something else into one
   * that cannot be merged, and must be left as it is. Says whether it did.
   */
  const keepInCopy = async (): Promise<boolean> => {
    const text = writeTasksFile(mine);
    // `listTree` does not list dot folders, so a name taken is only found by trying it.
    const taken = new Set<string>();
    while (taken.size < COPY_NAMES) {
      const copy = conflictCopyPath(taskStorePath, { at: clock.now(), copyMark }, taken);
      const created = await vault.createNote(copy, text, { conflictOf: taskStorePath });
      if (created._tag === "Ok") {
        unsaved.clear();
        notices.show({
          key: KEPT_IN_COPY,
          tone: "warn",
          text: t(tasksMessages.keptInCopy, { copy }),
          actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(KEPT_IN_COPY) }],
        });
        return true;
      }
      if (created.error._tag !== "AlreadyExists") return false;
      taken.add(copy);
    }
    return false;
  };

  /**
   * The one step that writes the file, never over a version not seen: a file
   * changed by something else is read again, the changes not written yet put
   * into it, and that is written. Into one that cannot be merged nothing is
   * written, but a conflict copy. Says whether every change is kept.
   */
  const save = async (): Promise<boolean> => {
    if (shown.off !== undefined) take(await readFile(vault));
    for (let attempt = 0; attempt < SAVE_ATTEMPTS && shown.off === undefined; attempt += 1) {
      if (unsaved.size === 0) return true;
      const written = new Map(unsaved);
      const outcome = await writeFile(writeTasksFile(shown.file));
      if (outcome === "failed") return false;
      if (outcome === "written") {
        // A task changed again during the write still has something to write.
        for (const [id, task] of written) if (unsaved.get(id) === task) unsaved.delete(id);
        return true;
      }
      take(await readFile(vault));
    }
    if (unsaved.size === 0) return true;
    const cannotMerge = shown.off !== undefined && shown.off._tag !== "ReadFailed";
    return cannotMerge ? keepInCopy() : false;
  };

  /** Lets go of the changes that could not be written (放棄修改). */
  const letGo = () => {
    notices.dismiss(NOT_SAVED);
    unsaved.clear();
    void tracked.flush().then(() => read());
  };

  const sayNotSaved = () =>
    notices.show({
      key: NOT_SAVED,
      tone: "danger",
      text: t(tasksMessages.notSaved),
      actions: [
        { label: t(commonMessages.tryAgain), run: () => void tracked.flush() },
        // Only a file that must not be written: any other failure may well pass.
        ...(shown.off === undefined ? [] : [{ label: t(tasksMessages.discard), run: letGo }]),
      ],
    });

  const autosave = createAutosave({
    clock,
    write: async () => {
      saving = save();
      const saved = await saving;
      saving = undefined;
      if (saved) {
        notices.dismiss(NOT_SAVED);
        // The tasks are the same, but written now (`isSaved`).
        show({ file: shown.file });
      } else sayNotSaved();
      return saved;
    },
  });
  const tracked = options.autosaves.track(autosave);

  const stamp = (at = clock.now()): ChangeStamp => ({ at, changeId: crypto.randomUUID() });

  /** Shows `file`, in which the tasks `ids` may have changed, and has it written if so. */
  const changed = (ids: readonly string[], file: TasksFile) => {
    if (file === shown.file) return;
    const before = new Set(shown.file.tasks);
    const wanted = new Set(ids);
    const changedHere = new Map(shown.changedHere);
    for (const task of file.tasks) {
      if (!wanted.has(task.id) || before.has(task)) continue;
      unsaved.set(task.id, task);
      changedHere.set(task.id, task);
    }
    show({ file, changedHere });
    autosave.changed();
  };

  const changeAll = (edits: readonly EditOf[]) => {
    if (!changeable()) return false;
    const now = clock.now();
    changed(
      edits.map(({ id }) => id),
      edits.reduce(
        (file, { id, edit, movedDescription }) =>
          changeTask(file, id, edit, stamp(now), movedDescription),
        shown.file,
      ),
    );
    return true;
  };

  return {
    getSnapshot: () => shown,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read,
    add: (raw, day, more = {}) => {
      const title = cleanTitle(raw);
      if (title === undefined || !changeable()) return undefined;
      const id = `t-${crypto.randomUUID()}`;
      changed([id], addTask(shown.file, { id, title, day, ...more }, stamp()));
      return id;
    },
    change: (id, edit, movedDescription) => changeAll([{ id, edit, movedDescription }]),
    changeAll,
    moved: async (folders) => {
      if (folders.size === 0) return;
      /** The IDs of the tasks that followed already. */
      const followed = new Set<string>();
      const follow = () => {
        if (shown.off !== undefined) return;
        const before = new Set(shown.file.tasks);
        const made = { at: clock.now(), newId: () => crypto.randomUUID() };
        const file = followFolders(shown.file, folders, made, followed);
        for (const task of file.tasks) if (!before.has(task)) followed.add(task.id);
        changed(
          file.tasks.map(({ id }) => id),
          file,
        );
      };
      // At once, so what is on screen goes on; then those that another program or tab linked since.
      follow();
      await read({ quiet: true });
      follow();
      await tracked.flush();
    },
    newSubtasks: new Map(),
    beingLinked: new Set(),
    typing: new Set(),
    isSaved: (id) => !unsaved.has(id),
    flush: tracked.flush,
  };
};

/** The open vault's task store. The root route provides it along with the vault. */
export const TaskStoreContext = createContext<TaskStore | undefined>(undefined);

export const useTaskStore = (): TaskStore =>
  useContext(TaskStoreContext) ?? panic("useTaskStore outside an open vault");

/** What the task store shows now. */
export const useTasks = (): TasksShown => {
  const store = useTaskStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
};
