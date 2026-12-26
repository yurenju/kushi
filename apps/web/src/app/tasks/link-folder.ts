import { fromTemplate } from "@kushi/core/core/daily-notes/index.ts";
import { type AutosaveGroup, type Clock, openForEditing } from "@kushi/core/core/saving/index.ts";
import {
  descriptionChangeOf,
  descriptionWithin,
  folderNameFor,
  linkedTasksIn,
  localDay,
  type Task,
  withDescription,
  withoutDescription,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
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
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { descriptionAt } from "@kushi/core/editor/core/index.ts";
import {
  type AsyncResult,
  err,
  gen,
  match,
  ok,
  unreachable,
} from "@kushi/core/lib/result/index.ts";
import type { ComingBack } from "../vault/coming-back.ts";
import type { OpenNotes } from "../vault/open-notes.ts";
import type { VaultListing } from "../vault/vault-listing.ts";
import type { TaskStore } from "./task-store.ts";
import { tasksOffReason } from "./tasks-off-notice.tsx";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { fileNameMessages } from "../vault/file-names.messages.ts";

/** What linking a task to a folder goes through. */
export type LinkServices = {
  readonly vault: Vault;
  readonly store: TaskStore;
  readonly listing: VaultListing;
  readonly autosaves: AutosaveGroup;
  readonly openNotes: OpenNotes;
  readonly comingBack: ComingBack;
  readonly clock: Clock;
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

/** Why a task's description is not in its main note, or the task not linked, in words. */
export class NotLinked {
  readonly _tag = "NotLinked";
  constructor(
    readonly why: string,
    /** What to go on with when it is tried again, when that is another than before. */
    readonly again?: LinkTarget,
  ) {}
}

/** How many times a note is written when it keeps changing outside in between. */
const WRITE_TRIES = 3;

/** `description` as it is to be in the note at `path` (`descriptionAt`), as far as the vault is listed. */
const describedAt = (listing: VaultListing, path: NotePath, description: string): string => {
  const files = listing.files();
  return files === undefined ? description : descriptionAt(files, path, description);
};

const whyNotRead = (path: NotePath, error: ReadNoteError): NotLinked =>
  new NotLinked(
    match(error, {
      FileNotFound: () => t(taskFoldersMessages.noteNotFound, { path }),
      NotUtf8: () => t(taskFoldersMessages.noteNotText, { path }),
      VaultAccessFailed: () => t(taskFoldersMessages.noteNotRead, { path }),
    }),
  );

const whyNotWritten = (path: NotePath, error: ReadNoteError | WriteNoteError): NotLinked => {
  switch (error._tag) {
    case "ChangedOutside":
      return new NotLinked(t(taskFoldersMessages.noteKeepsChanging, { path }));
    case "NoteTooLarge":
      return new NotLinked(t(taskFoldersMessages.noteTooLarge, { path }));
    case "VaultAccessFailed":
      return new NotLinked(t(taskFoldersMessages.noteNotWritten, { path }));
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
    return err(new NotLinked(t(taskFoldersMessages.noteUnsaved, { path })));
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
        : err(
            new NotLinked(
              t(taskFoldersMessages.templateNotRead, { template: withoutNoteExtension(path) }),
            ),
          ),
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
          return err(new NotLinked(t(taskFoldersMessages.nameInTheWay, { path })));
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
  { vault, listing }: LinkServices,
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
    childPath(above, folderNameFor(nameOf(folder), taken, t(fileNameMessages.untitled))),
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
  if (off !== undefined)
    return new NotLinked(tasksOffReason(off) ?? t(taskFoldersMessages.tasksNotReadYet));
  const task = file.tasks.find((one) => one.id === id && !one.deleted);
  if (task === undefined) return new NotLinked(t(taskFoldersMessages.taskDeleted));
  // The first one's, when two devices linked it to two (ADR 0023): that one may mend it.
  const [first] = linkedTasksIn(file).linkedTo(folder);
  return first === undefined || first.id === id
    ? { task }
    : new NotLinked(t(taskFoldersMessages.linkedTo, { title: taskName(first) }));
};

/** Why the task `id` cannot be linked to the folder of the note at `mainNote`, as the tasks file is now; undefined when it can. */
export const whyNotLinkable = async (
  services: LinkServices,
  id: string,
  mainNote: NotePath,
): Promise<NotLinked | undefined> => {
  const folder = folderOf(mainNote);
  if (folder === undefined) return new NotLinked(t(taskFoldersMessages.needsFolder));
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
  if (wanted === undefined) return err(new NotLinked(t(taskFoldersMessages.needsFolder)));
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
    return err(new NotLinked(t(taskFoldersMessages.tasksReadOnly)));
  }
  void store.flush();
  return ok(undefined);
};
