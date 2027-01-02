// The tasks (任務庫) of a vault open on this device, all in memory: what the
// person, another program or another device does to them and to the folders
// they are linked to (連結目錄), and what comes of that.
import { filesAfterMoves, vaultFilesOf } from "../../core/links/index.ts";
import { copyMark } from "../../core/saving/copy-mark-testing.ts";
import { createAutosave, createAutosaveGroup } from "../../core/saving/index.ts";
import { createManualClock } from "../../core/saving/manual-clock.ts";
import { parseTasksFile, type TaskEdit } from "../../core/tasks/index.ts";
import {
  filesIn,
  folderAt,
  foldersIn,
  moveFolder,
  moveOneFile,
  type NotePath,
  planFolderMove,
  VaultAccessFailed,
  type VaultEntry,
  visibleTree,
  withAdded,
} from "../../core/vault/index.ts";
import { createMemoryVault, type MemoryVault } from "../../core/vault/memory-vault.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import type { MovePlan } from "../../editor/core/index.ts";
import { err, panic } from "../../lib/result/index.ts";
import { createMemoryRecorder } from "../../sync/diagnostics/index.ts";
import {
  changesIn,
  edited,
  readTasks,
  TASKS,
  type TasksEdit,
} from "../../sync/tasks-file-testing.ts";
import type { ListedVault } from "../listed-files.ts";
import { done } from "../turns-testing.ts";
import { type LinkChoice, linkAsChosen, type LinkServices } from "./link-folder.ts";
import type { TaskNews } from "./task-news.ts";
import { createSavedTasks } from "./saved-tasks.ts";

/** Three days before these tests take place, in the minutes of a `TasksEdit`. */
const DAYS_AGO = -3 * 24 * 60;

/** A task there is to begin with: its ID is its title. */
export type TaskThere = Omit<TaskEdit, "folder"> & {
  readonly title: string;
  readonly folder?: string;
  /** When it was made, three days ago unless told otherwise. */
  readonly minute?: number;
};

/** The text of a tasks file with `tasks`. */
export const tasksText = (...tasks: readonly TaskThere[]): string =>
  tasks.reduce<string | undefined>((text, { title, folder, day = null, minute, ...rest }) => {
    const at = minute ?? DAYS_AGO;
    const more = { ...rest, ...(folder === undefined ? {} : { folder: notePath(folder) }) };
    const made = edited(text, {
      ...{ task: title, changeId: `made-${title}`, minute: at },
      set: { title, day },
    });
    return Object.keys(more).length === 0
      ? made
      : edited(made, { task: title, changeId: `had-${title}`, minute: at, set: more });
  }, undefined) ?? panic("a file of no tasks");

/** The tasks file `text`, as a newer Kushi writes it: its tasks can be seen, and not changed. */
export const ofNewerKushi = (text: string): string =>
  text.replace(/"version":\s*\d+/, '"version": 99');

/** What the vault is asked to write a note with. */
type Writing = "createNote" | "writeNote";

/** Opens a vault with `files`, whose tasks file is `text`, at 09:00 UTC on 23 December 2026: minute 0 of a `TasksEdit`. */
export const openTasks = async (
  text: string | undefined,
  files: Readonly<Record<string, string>> = {},
) => {
  const clock = createManualClock(new Date(Date.UTC(2026, 11, 23, 9)));
  const vault = createMemoryVault(
    { name: "筆記庫", files: { ...files, ...(text === undefined ? {} : { [TASKS]: text }) } },
    () => clock.now().getTime(),
  );
  /** The IDs of the changes there were to begin with; none in a file that cannot be read. */
  const start = parseTasksFile(text ?? "");
  const were = new Set(start._tag === "Ok" ? changesIn(text) : []);

  /** What is done just before the vault makes a write asked of it, by which and of what file, and whether that fails. */
  const before = new Map<string, () => void>();
  const failing = new Set<string>();
  const { createNote, writeNote } = vault;
  const writes: NotePath[] = [];
  const asked = (how: Writing, path: string) => {
    const key = `${how} ${path}`;
    const act = before.get(key);
    before.delete(key);
    act?.();
    return failing.has(key) ? err(new VaultAccessFailed("not now")) : undefined;
  };
  const watched: MemoryVault = {
    ...vault,
    createNote: async (path, ...more) => asked("createNote", path) ?? createNote(path, ...more),
    writeNote: async (path, ...more) => {
      writes.push(path);
      return asked("writeNote", path) ?? writeNote(path, ...more);
    },
  };

  const told: TaskNews[] = [];
  const tell = (news: TaskNews) => void told.push(news);
  const autosaves = createAutosaveGroup();
  let ids = 0;
  const store = createSavedTasks({
    ...{ vault: watched, clock, autosaves, copyMark, tell },
    newId: () => {
      ids += 1;
      return `here-${ids}`;
    },
  });

  let tree: readonly VaultEntry[] = [];
  const listing: ListedVault = {
    tree: () => tree,
    files: () => vaultFilesOf(tree),
    noteListFiles: () => filesIn(tree),
    folders: () => foldersIn(tree),
    provisional: () => false,
    failed: () => false,
    firstEnded: Promise.resolve(),
    subscribe: () => () => undefined,
    written: () => undefined,
    added: (file) => {
      tree = visibleTree(withAdded(tree, file));
    },
    list: async () => {
      const listed = await vault.listTree();
      tree = visibleTree(
        listed._tag === "Ok" ? listed.value : panic("the vault is not listed", listed.error),
      );
    },
  };
  await Promise.all([listing.list(), store.read()]);
  const comeBack = async () => {
    await listing.list();
    await store.read();
  };

  /** The notes open here, by path. */
  const open = new Map<NotePath, { readonly pending: () => boolean }>();
  const recorder = createMemoryRecorder({
    clock: { now: () => clock.now().getTime(), elapsed: () => 0 },
  });
  const services: LinkServices = {
    ...{ vault: watched, store, listing, autosaves, clock, recorder },
    openNotes: { get: (path) => open.get(path), hasUnwritten: () => false },
    comingBack: { runAfresh: comeBack },
    untitled: () => "未命名",
  };

  /** The tasks as the file has them. */
  const stored = () => readTasks(vault.textOf(TASKS) ?? panic("there is no tasks file")).tasks;
  const taskAt = (id: string) => stored().find((task) => task.id === id) ?? panic(`no task ${id}`);

  return {
    ...{ vault, clock, store, listing, services, recorder, told, tell, writes, stored, comeBack },
    /** The task as the file has it. */
    stands: taskAt,
    /** What each change of the task set that the file did not have to begin with. */
    changesOf: (id: string) =>
      taskAt(id)
        .changes.filter((change) => !were.has(change.id))
        .map(({ set }) => set),
    /** Lets `ms` go by, and what comes due in it be done. */
    wait: async (ms: number) => {
      clock.advance(ms);
      await done();
    },
    /** Another device or program changes the tasks file. */
    elsewhere: (...edits: readonly TasksEdit[]) =>
      vault.writeOutside(TASKS, edits.reduce(edited, vault.textOf(TASKS)) ?? panic("no edit")),
    /** Does `act` once the vault is about to write the file at `path`, before it does. */
    justBefore: (how: Writing, path: string, act: () => void) => before.set(`${how} ${path}`, act),
    /** Has the vault fail to write the file at `path`, until what this gives is called. */
    failing: (how: Writing, path: string) => {
      failing.add(`${how} ${path}`);
      return () => failing.delete(`${how} ${path}`);
    },
    /** Types `typed` at the start of the note at `path`, open here, which is saved as any is. */
    typeIn: (path: string, typed: string) => {
      const file = notePath(path);
      const autosave = createAutosave({
        clock,
        write: async () => {
          const read = await watched.readNote(file);
          if (read._tag === "Err") return false;
          const { text: now, version } = read.value;
          return (await watched.writeNote(file, typed + now, version))._tag === "Ok";
        },
      });
      autosaves.track(autosave);
      open.set(file, { pending: autosave.pending });
      autosave.changed();
    },
    /** Links the task to a folder as chosen: gives the main note it is linked to, or why it is not, and what is left to do. */
    link: async (id: string, choice: LinkChoice) => {
      let mainNote: NotePath | undefined;
      const failed = await linkAsChosen(services, id, choice, {
        rename: async (from, to) => {
          const moved = await moveOneFile(watched, from, to);
          await listing.list();
          return moved._tag === "Ok";
        },
        linked: (path) => {
          mainNote = path;
        },
        over: () => undefined,
      });
      await done();
      return { mainNote, why: failed?.why, again: failed?.again };
    },
    /**
     * Kushi moves the folder at `from` in this vault, all that was changed before written first, as
     * the app does: gives what became of the tasks' descriptions. `meanwhile` is done as the files move.
     */
    moveFolder: async (from: string, to: string, meanwhile?: () => void) => {
      await autosaves.flush();
      const [path, target] = [notePath(from), notePath(to)];
      const move = planFolderMove(folderAt(tree, path) ?? panic("no such folder"), target);
      const filesNow = vaultFilesOf(tree);
      const plan: MovePlan = {
        ...{ before: filesNow, after: filesAfterMoves(filesNow, move.files), moves: move.files },
      };
      meanwhile?.();
      const moved = await moveFolder(watched, move);
      if (moved._tag === "Err") panic("the folder is not moved", moved.error);
      const became = await store.moved(plan, new Map([[path, target]]));
      await listing.list();
      return became;
    },
  };
};
