import { fromTemplate } from "../../core/daily-notes/index.ts";
import { type AutosaveGroup, type Clock, openForEditing } from "../../core/saving/index.ts";
import {
  descriptionChangeOf,
  descriptionWithin,
  folderNameFor,
  linkedTasksIn,
  localDay,
  type Task,
  withDescription,
  withoutDescription,
} from "../../core/tasks/index.ts";
import {
  childPath,
  entriesIn,
  folderOf,
  matchKey,
  nameOf,
  nfc,
  type NotePath,
  type ReadNoteError,
  retryingChangedOutside,
  type Vault,
  type WriteNoteError,
} from "../../core/vault/index.ts";
import { descriptionAt } from "../../editor/core/index.ts";
import {
  type AsyncResult,
  err,
  gen,
  match,
  ok,
  type Result,
  unreachable,
} from "../../lib/result/index.ts";
import type { ListedVault } from "../listed-files.ts";
import type { OpenFile, UnwrittenNotes } from "../open-files.ts";
import type { ReadsAfresh } from "../read-again.ts";
import type { TasksOff, TaskStore } from "./task-store.ts";

/** What linking a task to a folder goes through. */
export type LinkServices = {
  readonly vault: Vault;
  readonly store: TaskStore;
  readonly listing: ListedVault;
  readonly autosaves: AutosaveGroup;
  readonly openNotes: UnwrittenNotes & {
    readonly get: (path: NotePath) => Pick<OpenFile, "pending"> | undefined;
  };
  readonly comingBack: ReadsAfresh;
  readonly clock: Clock;
  /** What a folder is called whose name has nothing else left, in the interface's language. */
  readonly untitled: () => string;
};

/** The main note a task is to have: `make` it, or take the one there. */
export type LinkTarget = {
  readonly mainNote: NotePath;
  readonly make?: {
    /** The note it starts from; undefined for a blank one. */
    readonly template: NotePath | undefined;
    /** Whether its folder is to be a new one too: one there by then is not it, and it gets a number. */
    readonly isNewFolder: boolean;
    /** Whether it was tried before, and may have been made: then the one there is it. */
    readonly wasTried?: boolean;
  };
  /** The descriptions tries before may have put at the end of the main note: one still there makes way for what it is by now. */
  readonly tried?: readonly string[];
};

/** What was chosen: the main note (主筆記), and the note to be renamed to be it first, if one was picked. */
export type LinkChoice = LinkTarget & { readonly rename?: NotePath };

/** Why a task's description is not in its main note, or the task not linked; `path` is the main note's. */
export type WhyNotLinked =
  | {
      readonly _tag:
        | "NoteNotFound"
        | "NoteNotText"
        | "NoteNotRead"
        | "NoteKeepsChanging"
        | "NoteTooLarge"
        | "NoteNotWritten"
        /** It is open, or was, with changes not written yet. */
        | "NoteUnsaved"
        /** It cannot be made: a file has the name of one of its folders. */
        | "NameInTheWay";
      readonly path: NotePath;
    }
  | { readonly _tag: "TemplateNotRead"; readonly template: NotePath }
  /** The tasks cannot be changed now. */
  | { readonly _tag: "TasksOff"; readonly off: TasksOff }
  | { readonly _tag: "TasksReadOnly" }
  | { readonly _tag: "TaskDeleted" }
  /** The folder is linked to `other`. */
  | { readonly _tag: "LinkedTo"; readonly other: Task }
  /** The main note is at the top of the vault. */
  | { readonly _tag: "NeedsFolder" };

/** A task's description is not in its main note, or the task not linked. */
export class NotLinked {
  readonly _tag = "NotLinked";
  constructor(
    readonly why: WhyNotLinked,
    /** What to go on with when it is tried again, when that is another than before. */
    readonly again?: LinkTarget,
  ) {}
}

/** How many times a note is written when it keeps changing outside in between. */
const WRITE_TRIES = 3;

/** `description` as it is to be in the note at `path` (`descriptionAt`), as far as the vault is listed. */
const describedAt = (listing: ListedVault, path: NotePath, description: string): string => {
  const files = listing.files();
  return files === undefined ? description : descriptionAt(files, path, description);
};

const whyNotRead = (path: NotePath, error: ReadNoteError): NotLinked =>
  new NotLinked(
    match(error, {
      FileNotFound: (): WhyNotLinked => ({ _tag: "NoteNotFound", path }),
      NotUtf8: (): WhyNotLinked => ({ _tag: "NoteNotText", path }),
      VaultAccessFailed: (): WhyNotLinked => ({ _tag: "NoteNotRead", path }),
    }),
  );

const whyNotWritten = (path: NotePath, error: ReadNoteError | WriteNoteError): NotLinked => {
  switch (error._tag) {
    case "ChangedOutside":
      return new NotLinked({ _tag: "NoteKeepsChanging", path });
    case "NoteTooLarge":
      return new NotLinked({ _tag: "NoteTooLarge", path });
    case "VaultAccessFailed":
      return new NotLinked({ _tag: "NoteNotWritten", path });
    case "FileNotFound":
    case "NotUtf8":
      return whyNotRead(path, error);
    default:
      return unreachable(error);
  }
};

/** The descriptions a link has put, or tried to put, in its main note, those of the tries before first. */
type Tried = Set<string>;

/**
 * Puts `description` at the end of the note at `path`, unless it is there
 * already, in place of one of `tried` that is. Through its file, an editor on it having written all of its own
 * first, and reading it again after: undo there does not take it out.
 */
const addToNote = async (
  services: LinkServices,
  path: NotePath,
  description: string,
  tried: Tried = new Set(),
): AsyncResult<void, NotLinked> => {
  const { vault, listing, openNotes, clock } = services;
  if (openNotes.get(path)?.pending() === true || openNotes.hasUnwritten(path)) {
    return err(new NotLinked({ _tag: "NoteUnsaved", path }));
  }
  const added = await retryingChangedOutside(WRITE_TRIES, () =>
    gen(async function* () {
      const { text, version } = yield* await vault.readNote(path);
      const before = [...tried]
        .filter((one) => one !== description)
        .reduce(withoutDescription, text);
      const wanted = withDescription(before, description);
      if (wanted === text) return;
      tried.add(description);
      const written = yield* await vault.writeNote(path, wanted, version);
      listing.written(path, clock.now().getTime(), { token: written.token });
    }),
  );
  if (added._tag === "Err") return err(whyNotWritten(path, added.error));
  await services.comingBack.runAfresh();
  return ok(undefined);
};

/** What a main note made now starts with: the note at `template`, blank when that is gone. */
const startOf = async (
  { vault, listing, clock }: LinkServices,
  template: NotePath | undefined,
): AsyncResult<string, NotLinked> => {
  if (template === undefined) return ok("");
  // As the vault writes it, which may be another way than the settings do.
  const path =
    listing.noteListFiles()?.find((file) => nfc(file.path) === nfc(template))?.path ?? template;
  return match(await vault.readNote(path), {
    Ok: ({ value }) => ok(fromTemplate(openForEditing(path, value).text, localDay(clock.now()))),
    Err: ({ error }) =>
      error._tag === "FileNotFound"
        ? ok("")
        : err(new NotLinked({ _tag: "TemplateNotRead", template: path })),
  });
};

type MainNoteMade = NonNullable<LinkTarget["make"]>;

/** Makes the main note with `description` in it, or adds that to the one found there. */
const makeMainNote = async (
  services: LinkServices,
  path: NotePath,
  { template }: MainNoteMade,
  description: string,
  tried: Tried,
): AsyncResult<void, NotLinked> => {
  const start = await startOf(services, template);
  if (start._tag === "Err") return start;
  return match(await services.vault.createNote(path, withDescription(start.value, description)), {
    Ok: async () => {
      tried.add(description);
      return ok(undefined);
    },
    Err: async ({ error }) => {
      switch (error._tag) {
        case "AlreadyExists":
          return addToNote(services, path, description, tried);
        case "FileNotFound":
          return err(new NotLinked({ _tag: "NameInTheWay", path }));
        case "NoteTooLarge":
          return err(whyNotWritten(path, error));
        case "VaultAccessFailed":
          // It may have been made all the same.
          tried.add(description);
          return err(whyNotWritten(path, error));
        default:
          return unreachable(error);
      }
    },
  });
};

/**
 * Where the main note of the new folder that `path` is in goes: there, or
 * with a number after the folder's name when one of that name has appeared
 * since the vault was listed, unless its main note ends with `description`:
 * then it is the one this link made on a try before, or on another device.
 */
const placeOfNew = async (
  { vault, listing, untitled }: LinkServices,
  path: NotePath,
  description: string,
): Promise<NotePath> => {
  await listing.list();
  const folder = folderOf(path);
  if (folder === undefined) return path;
  const above = folderOf(folder);
  const taken = entriesIn(listing.tree() ?? [], above).map(({ name }) => name);
  if (!taken.some((name) => matchKey(name) === matchKey(nameOf(folder)))) return path;
  const there = await vault.readNote(path);
  const isIt =
    description.trim() !== "" &&
    there._tag === "Ok" &&
    descriptionWithin(there.value.text, description);
  if (isIt) return path;
  return childPath(
    childPath(above, folderNameFor(nameOf(folder), taken, untitled())),
    nameOf(path),
  );
};

/** The task `id` as it is now, when it can be linked to `folder`. */
const linkable = (
  { store }: LinkServices,
  id: string,
  folder: NotePath,
): { readonly task: Task } | NotLinked => {
  const { file, off } = store.getSnapshot();
  if (off !== undefined) return new NotLinked({ _tag: "TasksOff", off });
  const task = file.tasks.find((one) => one.id === id && !one.deleted);
  if (task === undefined) return new NotLinked({ _tag: "TaskDeleted" });
  // The first one's, when two devices linked it to two (ADR 0023): that one may mend it.
  const [first] = linkedTasksIn(file).linkedTo(folder);
  return first === undefined || first.id === id
    ? { task }
    : new NotLinked({ _tag: "LinkedTo", other: first });
};

/** Why the task `id` cannot be linked to the folder of the note at `mainNote`, as the tasks file is now; undefined when it can. */
const whyNotLinkable = async (
  services: LinkServices,
  id: string,
  mainNote: NotePath,
): Promise<NotLinked | undefined> => {
  const folder = folderOf(mainNote);
  if (folder === undefined) return new NotLinked({ _tag: "NeedsFolder" });
  await services.store.read();
  const now = linkable(services, id, folder);
  return "task" in now ? undefined : now;
};

/**
 * Links the task `id` to the folder of `target`'s main note, its description
 * (說明) moved there. The note is written first; only then, in one change,
 * is the task linked and its description blank. So whatever fails leaves the
 * task as it was, and trying again adds nothing twice, nor the description it
 * had then beside the one it has by now. Gives the main note,
 * which is in another folder than asked for when a new one got a number.
 */
export const linkFolder = async (
  services: LinkServices,
  id: string,
  target: LinkTarget,
): AsyncResult<NotePath, NotLinked> => {
  const { store, listing } = services;
  const { make } = target;
  if (listing.provisional()) await listing.firstEnded;
  const wanted = folderOf(target.mainNote);
  if (wanted === undefined) return err(new NotLinked({ _tag: "NeedsFolder" }));
  await store.read();
  const before = linkable(services, id, wanted);
  if (!("task" in before)) return err(before);
  const { description } = before.task;
  await services.autosaves.flush();
  const moved = (to: NotePath) => describedAt(listing, to, description);
  const mainNote =
    make?.isNewFolder === true && make.wasTried !== true
      ? await placeOfNew(services, target.mainNote, moved(target.mainNote))
      : target.mainNote;
  const folder = folderOf(mainNote) ?? wanted;
  const tried: Tried = new Set(target.tried);
  const written =
    make === undefined
      ? await addToNote(services, mainNote, moved(mainNote), tried)
      : await makeMainNote(services, mainNote, make, moved(mainNote), tried);
  const again: LinkTarget = {
    mainNote,
    ...(make === undefined ? {} : { make: { ...make, wasTried: true } }),
    tried: [...tried],
  };
  // Listed first: linked, the task would for a moment be one whose folder is missing.
  await listing.list();
  if (written._tag === "Err") return err(new NotLinked(written.error.why, again));
  // Another device may have changed the task meanwhile, or linked the folder.
  await store.read();
  const now = linkable(services, id, folder);
  if (!("task" in now)) return err(new NotLinked(now.why, again));
  // A description changed meanwhile stays, and the main note's page offers to move it.
  store.change(id, { folder }, descriptionChangeOf(before.task)?.id);
  void store.flush();
  return ok(mainNote);
};

/** What becomes of a link that is made as it was chosen, for who chose it. */
export type Linking = {
  /** Renames the note at `from` to `to`; false when it could not, which it says itself. */
  readonly rename: (from: NotePath, to: NotePath) => Promise<boolean>;
  /** The task is linked, to the folder of `mainNote`; it is still not to be edited. */
  readonly linked: (mainNote: NotePath) => void;
  /** It is over, whatever came of it: the task can be edited again. */
  readonly over: () => void;
};

/**
 * Links the task `id` as it was chosen, unless it is being linked already.
 * Until that is over the task is not to be edited (`TasksShown.beingLinked`).
 * Gives why it was not linked, and what is left to do when that is tried
 * again; undefined when it is linked, or was said why not.
 */
export const linkAsChosen = async (
  services: LinkServices,
  id: string,
  { rename: renamed, ...target }: LinkChoice,
  { rename, linked, over }: Linking,
): Promise<{ readonly why: WhyNotLinked; readonly again: LinkChoice } | undefined> => {
  const { store } = services;
  if (store.getSnapshot().beingLinked.has(id)) return undefined;
  store.setBeingLinked(id, true);
  const link = async () => {
    if (renamed !== undefined) {
      const error = await whyNotLinkable(services, id, target.mainNote);
      if (error !== undefined) return { why: error.why, again: { ...target, rename: renamed } };
      if (!(await rename(renamed, target.mainNote))) return undefined;
    }
    const done = await linkFolder(services, id, target);
    if (done._tag === "Ok") {
      linked(done.value);
      return undefined;
    }
    return { why: done.error.why, again: done.error.again ?? target };
  };
  return link().finally(() => {
    store.setBeingLinked(id, false);
    over();
  });
};

/** Why a task unlinked from a folder is not linked to it again. */
export type WhyNotAgain =
  /** The folder is linked to `other` by now. */
  | { readonly _tag: "FolderLinked"; readonly other: Task }
  /** The task is linked to `folder` by now. */
  | { readonly _tag: "TaskLinked"; readonly folder: NotePath }
  | { readonly _tag: "FolderGone" }
  | { readonly _tag: "TasksReadOnly" };

/** Why the task `id`, unlinked from `folder`, is not linked to it again, as things are now; undefined when it can be. */
const whyNotAgain = (
  store: TaskStore,
  listing: ListedVault,
  id: string,
  folder: NotePath,
): WhyNotAgain | undefined => {
  const { file } = store.getSnapshot();
  const [other] = linkedTasksIn(file).linkedTo(folder);
  if (other !== undefined && other.id !== id) return { _tag: "FolderLinked", other };
  const now = file.tasks.find((one) => one.id === id)?.folder;
  if (now !== undefined && now !== null) return { _tag: "TaskLinked", folder: now };
  const isThere = listing.folders()?.some((one) => nfc(one) === nfc(folder)) ?? false;
  // Not all listed, it is not said to be missing.
  const isGone = !isThere && !listing.provisional() && !listing.failed();
  return isGone ? { _tag: "FolderGone" } : undefined;
};

/** A task unlinked from its folder (取消連結目錄). */
export type Unlinked = {
  readonly task: Task;
  readonly folder: NotePath;
  /** Links it to that folder again, if it still can be. */
  readonly linkAgain: () => Result<void, WhyNotAgain>;
};

/** 取消連結目錄: the task has a description of its own again; no file is touched. Undefined when it is linked to none, or the tasks cannot be changed. */
export const unlinkFolder = (
  store: TaskStore,
  listing: ListedVault,
  task: Task,
): Unlinked | undefined => {
  const { id, folder } = task;
  if (folder === null || !store.change(id, { folder: null })) return undefined;
  void store.flush();
  return {
    task,
    folder,
    linkAgain: () => {
      const why = whyNotAgain(store, listing, id, folder);
      if (why !== undefined) return err(why);
      return store.change(id, { folder }) ? ok(undefined) : err({ _tag: "TasksReadOnly" });
    },
  };
};

/** 搬進主筆記: the description a linked task was given since goes to the end of its main note too. */
export const moveDescription = async (
  services: LinkServices,
  id: string,
  mainNote: NotePath,
): AsyncResult<void, NotLinked> => {
  const { store } = services;
  // As it is now: the page may list what it was as something else began to be edited.
  const task = store.getSnapshot().file.tasks.find((one) => one.id === id);
  if (task === undefined) return ok(undefined);
  const moved = describedAt(services.listing, mainNote, task.description);
  await services.autosaves.flush();
  const added = await addToNote(services, mainNote, moved);
  if (added._tag === "Err") return added;
  if (!store.change(id, {}, descriptionChangeOf(task)?.id)) {
    return err(new NotLinked({ _tag: "TasksReadOnly" }));
  }
  void store.flush();
  return ok(undefined);
};
