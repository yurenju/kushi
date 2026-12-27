import { createContext, useContext, useSyncExternalStore } from "react";
import {
  addTask,
  changeTask,
  type ChangeStamp,
  cleanTitle,
  type Day,
  emptyTasksFile,
  NewerTasksFile,
  parseTasksFile,
  reapplyTasks,
  redescribed,
  type Task,
  type TaskEdit,
  tasksAfterMove,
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
import { descriptionAfterMove, type MovePlan } from "@kushi/core/editor/core/index.ts";
import { match, panic } from "@kushi/core/lib/result/index.ts";
import {
  conflictCopyPath,
  type DescriptionsMoved,
  leavesDescriptions,
} from "@kushi/core/sync/index.ts";
import type { Notices } from "../notice/notices.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { createHalfEdited, type HalfEdited } from "./half-edited.ts";
import type { RowLeft } from "./row-left.ts";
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
  /** The IDs of the tasks being linked to a folder (`useLinkFolder`): not to be edited, as their descriptions are on the move. */
  readonly beingLinked: ReadonlySet<string>;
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
   * This app made the move `plan`, file by file, of `folders` among others:
   * the tasks linked to one, or to one inside, are linked to where it is
   * now, and the links in descriptions (說明) point to the files they pointed
   * to. Resolves once that is written, to what became of the descriptions,
   * undefined when none had a link to change; a tasks file that cannot be
   * changed stays as it is.
   */
  readonly moved: (plan: MovePlan, folders: Moved) => Promise<DescriptionsMoved | undefined>;
  /**
   * A Kushi server is about to make a move, and changes the tasks as it does.
   * Until it is told how that went, tasks read already are not read again.
   */
  readonly beforeServerMove: () => {
    /** It made the move: reads the tasks again, and makes the same changes to the links of descriptions written here meanwhile. */
    readonly made: (plan: MovePlan) => Promise<void>;
    readonly failed: () => Promise<void>;
  };
  /** The move `plan` was made elsewhere, the tasks with it: the links of descriptions written here and not saved yet follow. */
  readonly movedElsewhere: (plan: MovePlan) => void;
  /**
   * Calls `listener` with each move, at the moment the descriptions here
   * follow it, for what is half typed to do the same. Returns a function that
   * unsubscribes.
   */
  readonly onMoved: (listener: (plan: MovePlan) => void) => () => void;
  /** What is half typed as the title of a new subtask, by the task it would be under: kept only while the vault is open. */
  readonly newSubtasks: Map<string, string>;
  /** What is half typed as a new task in the daily note of a day, kept as those are. */
  readonly newTasks: Map<Day, string>;
  /** What is typed in tasks and not in them yet, between the pages that edit them. */
  readonly halfEdited: HalfEdited;
  /** The rows pages were left from for the page of a task (`useRowLeft`), by the key of the page's entry on the history. */
  readonly rowsLeft: Map<string, RowLeft>;
  /** Says that the task `id` is being linked to a folder, or no longer is (`TasksShown`). */
  readonly setBeingLinked: (id: string, is: boolean) => void;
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

/** The descriptions of the tasks in `file`, by ID. */
const descriptionsOf = (file: TasksFile): ReadonlyMap<string, string> =>
  new Map(file.tasks.map(({ id, description }) => [id, description]));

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
    beingLinked: new Set(),
  };
  /** The version of the file `shown` goes on from; undefined while there is none. */
  let base: FileVersion | undefined;
  /** The tasks with changes not written yet, as this device has them. */
  const unsaved = new Map<string, Task>();
  let saving: Promise<boolean> | undefined;
  /** The descriptions of the tasks as the file last had them, read or written, by ID. */
  let inFile: ReadonlyMap<string, string> = new Map();
  /**
   * The description last given to each task here, by ID, and the one the file
   * had before; `replacedBy`, what a server's move made of that one meanwhile.
   */
  const writtenHere = new Map<
    string,
    { readonly before: string; readonly description: string; readonly replacedBy?: string }
  >();
  /** The tasks as last shown while they could be changed, those changes in them. */
  let mine: TasksFile = emptyTasksFile;
  const halfEdited = createHalfEdited();
  const listeners = new Set<() => void>();
  const moveListeners = new Set<(plan: MovePlan) => void>();

  const show = (next: Partial<TasksShown> & Pick<TasksShown, "file">) => {
    shown = { ...shown, ...next };
    for (const listener of listeners) listener();
  };

  /** Whether changes may be made: they may wait for the first read, for nothing else. */
  const changeable = () => shown.off === undefined || shown.off._tag === "NotRead";

  /**
   * What was written here counts over what the server's move made of the
   * description before it, whichever clock is ahead: the move changes no words.
   */
  const putBackReplaced = () => {
    const replaced = [...writtenHere].filter(([, { replacedBy }]) => replacedBy !== undefined);
    if (replaced.length === 0) return;
    // Read again, the file has that move: from here on another change like it is someone's own.
    for (const [id, { before, description }] of replaced) {
      writtenHere.set(id, { before, description });
    }
    const now = descriptionsOf(shown.file);
    changeAll(
      replaced.flatMap(([id, { description, replacedBy }]) =>
        now.get(id) === replacedBy ? [{ id, edit: { description } }] : [],
      ),
    );
  };

  /** Goes on from what was read, with the changes not written yet put into it. */
  const take = (read: FileRead) => {
    switch (read._tag) {
      case "Read":
        base = read.version;
        inFile = descriptionsOf(read.file);
        show({ file: reapplyTasks(read.file, [...unsaved.values()]), off: undefined });
        putBackReplaced();
        return;
      case "NoFile":
        base = undefined;
        inFile = new Map();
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

  /**
   * How many moves the server is making now. What it made of the tasks, read
   * before what is typed here follows too (`followWritten`), would have links
   * in it taken for ones from before the move.
   */
  let serverMoves = 0;

  const read = async (how?: { readonly quiet: boolean }) => {
    if (serverMoves > 0 && shown.off === undefined) return;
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
      const { file } = shown;
      const outcome = await writeFile(writeTasksFile(file));
      if (outcome === "failed") return false;
      if (outcome === "written") {
        inFile = descriptionsOf(file);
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
    const were = descriptionsOf(shown.file);
    for (const task of file.tasks) {
      if (!wanted.has(task.id) || before.has(task)) continue;
      unsaved.set(task.id, task);
      changedHere.set(task.id, task);
      const { id, description } = task;
      if (description !== were.get(id)) {
        const { replacedBy } = writtenHere.get(id) ?? {};
        const stored = inFile.get(id) ?? "";
        writtenHere.set(id, {
          before: stored,
          description,
          // Until the file is read again with it.
          ...(replacedBy === undefined || stored === replacedBy ? {} : { replacedBy }),
        });
      }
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

  const tellOfMove = (plan: MovePlan) => {
    halfEdited.moved(plan);
    for (const listener of moveListeners) listener(plan);
  };

  /**
   * Has the descriptions written here follow `plan`, a move the server made,
   * as long as `isOurs` tells that it had not seen them; also one that the
   * server's own change of what was there before has taken the place of.
   */
  const followWritten = (plan: MovePlan, isOurs: (id: string) => boolean) => {
    tellOfMove(plan);
    const now = descriptionsOf(shown.file);
    const edits = [...writtenHere].flatMap(([id, { before, description }]) => {
      const current = now.get(id);
      const beforeNow = descriptionAfterMove(plan, before);
      const isReplaced = current === beforeNow && beforeNow !== before;
      if (!isReplaced && !(current === description && isOurs(id))) return [];
      const after = descriptionAfterMove(plan, description);
      writtenHere.set(id, {
        before,
        description: after,
        ...(beforeNow === before || beforeNow === after ? {} : { replacedBy: beforeNow }),
      });
      return after === current ? [] : [{ id, edit: { description: after } }];
    });
    changeAll(edits);
  };

  /** What became of the descriptions with links `plan` changes, when the tasks cannot be changed. */
  const leftByMove = async (plan: MovePlan): Promise<DescriptionsMoved | undefined> => {
    const file = await vault.readNote(taskStorePath);
    if (file._tag === "Err" && file.error._tag === "FileNotFound") return undefined;
    const isLeft = leavesDescriptions(file._tag === "Ok" ? file.value.text : undefined, plan);
    return isLeft ? { rewritten: 0, left: true } : undefined;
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
    moved: async (plan, folders) => {
      tellOfMove(plan);
      /** The IDs of the tasks that followed already, and of those whose descriptions did. */
      const [followed, relinkedTasks] = [new Set<string>(), new Set<string>()];
      const relinked = (description: string) => descriptionAfterMove(plan, description);
      const follow = () => {
        if (shown.off !== undefined) return;
        const before = new Set(shown.file.tasks);
        const made = { at: clock.now(), newId: () => crypto.randomUUID() };
        const file = tasksAfterMove(shown.file, folders, made, { relinked, followed });
        for (const task of file.tasks) if (!before.has(task)) followed.add(task.id);
        for (const id of redescribed(shown.file, file)) relinkedTasks.add(id);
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
      if (shown.off !== undefined) return leftByMove(plan);
      if (relinkedTasks.size === 0) return undefined;
      // One that could not be written is told of by itself (`sayNotSaved`), and tried again.
      return { rewritten: relinkedTasks.size, left: false };
    },
    beforeServerMove: () => {
      // All that is saved, the server has.
      for (const id of writtenHere.keys()) if (!unsaved.has(id)) writtenHere.delete(id);
      serverMoves += 1;
      const over = () => {
        serverMoves -= 1;
        return read({ quiet: true });
      };
      return {
        made: async (plan) => {
          await over();
          followWritten(plan, () => true);
        },
        failed: over,
      };
    },
    movedElsewhere: (plan) => followWritten(plan, (id) => unsaved.has(id)),
    onMoved: (listener) => {
      moveListeners.add(listener);
      return () => moveListeners.delete(listener);
    },
    newSubtasks: new Map(),
    newTasks: new Map(),
    halfEdited,
    rowsLeft: new Map(),
    setBeingLinked: (id, is) => {
      const others = [...shown.beingLinked].filter((one) => one !== id);
      show({ file: shown.file, beingLinked: new Set(is ? [...others, id] : others) });
    },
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
