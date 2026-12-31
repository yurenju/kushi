import { createContext, useContext, useSyncExternalStore } from "react";
import type { AutosaveGroup, Clock } from "@kushi/core/core/saving/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import {
  createTaskStore as createStore,
  type TasksShown,
  type TaskStore as Store,
} from "@kushi/core/workflows/tasks/task-store.ts";
import type { Notices } from "../notice/notices.ts";
import { copyMark } from "../vault/file-names.ts";
import { createHalfEdited, type HalfEdited } from "./half-edited.ts";
import type { RowLeft } from "./row-left.ts";
import { taskNoticesIn } from "./task-notices.ts";

/** The task store (任務庫) of the open vault, and what its pages leave for one another while the vault is open. */
export type TaskStore = Store & {
  /** What is half typed as the title of a new subtask, by the task it would be under: kept only while the vault is open. */
  readonly newSubtasks: Map<string, string>;
  /** What is half typed as a new task in the daily note of a day, kept as those are. */
  readonly newTasks: Map<Day, string>;
  /** What is typed in tasks and not in them yet, between the pages that edit them. */
  readonly halfEdited: HalfEdited;
  /** The rows pages were left from for the page of a task (`useRowLeft`), by the key of the page's entry on the history. */
  readonly rowsLeft: Map<string, RowLeft>;
  /** Where tasks are being edited, what puts the text typed there so far into the tasks: for what must know of it before that ends. */
  readonly typing: Set<() => void>;
};

/** The task store of `vault`, which says in `notices` what comes of its saving. */
export const createTaskStore = ({
  notices,
  ...options
}: {
  readonly vault: Vault;
  readonly clock: Clock;
  readonly autosaves: AutosaveGroup;
  readonly notices: Notices;
}): TaskStore => {
  const store = createStore({
    ...options,
    copyMark,
    newId: () => crypto.randomUUID(),
    tell: taskNoticesIn(notices),
  });
  const halfEdited = createHalfEdited();
  // Before any page hears of a move: this is told first, as the first to listen.
  store.onMoved(halfEdited.moved);
  return {
    ...store,
    newSubtasks: new Map(),
    newTasks: new Map(),
    halfEdited,
    rowsLeft: new Map(),
    typing: new Set(),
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
