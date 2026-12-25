import { fromTemplate } from "@kushi/core/core/daily-notes/index.ts";
import { type AutosaveGroup, type Clock, openForEditing } from "@kushi/core/core/saving/index.ts";
import {
  linkedTasksIn,
  localDay,
  type Task,
  withDescription,
} from "@kushi/core/core/tasks/index.ts";
import {
  childPath,
  folderOf,
  nfc,
  type NotePath,
  type ReadNoteError,
  retryingChangedOutside,
  type Vault,
  type WriteNoteError,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { rewriteLinks } from "@kushi/core/editor/core/index.ts";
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

/** The main note a task is to have: `make` it, from the note at `template` if there is one, or take the one there. */
export type LinkTarget = {
  readonly mainNote: NotePath;
  readonly make?: { readonly template: NotePath | undefined };
};

/** Why a task's description is not in its main note, or the task not linked, in words. */
class NotLinked {
  readonly _tag = "NotLinked";
  constructor(readonly why: string) {}
}

/** How many times a note is written when it keeps changing outside in between. */
const WRITE_TRIES = 3;

/** Where a description's links are written from, as far as resolving them goes: a file at the vault's root. */
export const DESCRIPTION_AT = childPath(undefined, "說明");

/** `description` as it is to be in the note at `path`: its links, written from the vault's root, point to the same files. */
const descriptionAt = (listing: VaultListing, path: NotePath, description: string): string => {
  const files = listing.files();
  if (files === undefined) return description;
  const plan = { before: files, after: files, moves: new Map([[DESCRIPTION_AT, path]]) };
  const [rewritten] = rewriteLinks(plan, [{ path: DESCRIPTION_AT, text: description }]);
  return rewritten?.text ?? description;
};

const whyNotRead = (path: NotePath, error: ReadNoteError): NotLinked =>
  new NotLinked(
    match(error, {
      FileNotFound: () => `找不到「${path}」。`,
      NotUtf8: () => `讀不懂「${path}」的內容。`,
      VaultAccessFailed: () => `讀不到「${path}」。`,
    }),
  );

const whyNotWritten = (path: NotePath, error: ReadNoteError | WriteNoteError): NotLinked => {
  switch (error._tag) {
    case "ChangedOutside":
      return new NotLinked(`「${path}」一直在別的地方被修改。`);
    case "NoteTooLarge":
      return new NotLinked(`「${path}」加上說明就太大了。`);
    case "VaultAccessFailed":
      return new NotLinked(`「${path}」寫不進去。`);
    case "FileNotFound":
    case "NotUtf8":
      return whyNotRead(path, error);
    default:
      return unreachable(error);
  }
};

/**
 * Puts `description` at the end of the note at `path`, unless it is there
 * already. Through its file, an editor on it having written all of its own
 * first, and reading it again after: undo there does not take it out.
 */
const addToNote = async (
  services: LinkServices,
  path: NotePath,
  description: string,
): AsyncResult<void, NotLinked> => {
  const { vault, listing, openNotes, clock } = services;
  if (openNotes.get(path)?.pending() === true || openNotes.hasUnwritten(path)) {
    return err(new NotLinked(`「${path}」還有沒存進去的修改。`));
  }
  const added = await retryingChangedOutside(WRITE_TRIES, () =>
    gen(async function* () {
      const { text, version } = yield* await vault.readNote(path);
      const wanted = withDescription(text, description);
      if (wanted === text) return;
      const written = yield* await vault.writeNote(path, wanted, version);
      listing.written(path, clock.now().getTime(), { token: written.token });
    }),
  );
  if (added._tag === "Err") return err(whyNotWritten(path, added.error));
  await services.comingBack.run();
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
        : err(new NotLinked(`讀不到範本「${withoutNoteExtension(path)}」。`)),
  });
};

/** Makes the main note with `description` in it, or adds that to the one found there: from a try before this one, say. */
const makeMainNote = async (
  services: LinkServices,
  path: NotePath,
  template: NotePath | undefined,
  description: string,
): AsyncResult<void, NotLinked> => {
  const start = await startOf(services, template);
  if (start._tag === "Err") return start;
  return match(await services.vault.createNote(path, withDescription(start.value, description)), {
    Ok: async () => ok(undefined),
    Err: async ({ error }) => {
      switch (error._tag) {
        case "AlreadyExists":
          return addToNote(services, path, description);
        case "FileNotFound":
          return err(new NotLinked(`「${path}」建立不了：路徑上有同名的檔案。`));
        case "NoteTooLarge":
        case "VaultAccessFailed":
          return err(whyNotWritten(path, error));
        default:
          return unreachable(error);
      }
    },
  });
};

/** The task `id` as it is now, when it can be linked to `folder`. */
const linkable = (
  { store }: LinkServices,
  id: string,
  folder: NotePath,
): { readonly task: Task } | NotLinked => {
  const { file, off } = store.getSnapshot();
  if (off !== undefined) return new NotLinked(tasksOffReason(off) ?? "任務還沒讀完。");
  const task = file.tasks.find((one) => one.id === id && !one.deleted);
  if (task === undefined) return new NotLinked("這個任務已經刪除了。");
  const other = linkedTasksIn(file)
    .linkedTo(folder)
    .find((one) => one.id !== id);
  return other === undefined ? { task } : new NotLinked(`「${other.title}」已經連結這個目錄。`);
};

/**
 * Links the task `id` to the folder of `target`'s main note, its description
 * (說明) moved there. The note is written first; only then, in one change,
 * is the task linked and its description blank. So whatever fails leaves the
 * task as it was, and trying again adds nothing twice.
 */
export const linkFolder = async (
  services: LinkServices,
  id: string,
  { mainNote, make }: LinkTarget,
): AsyncResult<NotePath, NotLinked> => {
  const { store, listing } = services;
  const folder = folderOf(mainNote);
  if (folder === undefined) return err(new NotLinked("主筆記要在一個目錄裡。"));
  if (listing.provisional()) await listing.firstEnded;
  await store.read();
  const before = linkable(services, id, folder);
  if (!("task" in before)) return err(before);
  const { description } = before.task;
  const moved = descriptionAt(listing, mainNote, description);
  await services.autosaves.flush();
  const written =
    make === undefined
      ? await addToNote(services, mainNote, moved)
      : await makeMainNote(services, mainNote, make.template, moved);
  // Listed first: linked, the task would for a moment be one whose folder is missing.
  await listing.list();
  if (written._tag === "Err") return written;
  const now = linkable(services, id, folder);
  if (!("task" in now)) return err(now);
  // Changed meanwhile, on another device say: it stays, and the main note's page offers to move it.
  const isMoved = now.task.description === description;
  store.change(id, { folder, ...(isMoved ? { description: "" } : {}) });
  void store.flush();
  return ok(mainNote);
};

/** 搬進主筆記: the description a linked task was given since goes to the end of its main note too. */
export const moveDescription = async (
  services: LinkServices,
  { id, description }: Task,
  mainNote: NotePath,
): AsyncResult<void, NotLinked> => {
  const { store } = services;
  const moved = descriptionAt(services.listing, mainNote, description);
  await services.autosaves.flush();
  const added = await addToNote(services, mainNote, moved);
  if (added._tag === "Err") return added;
  const now = store.getSnapshot().file.tasks.find((one) => one.id === id);
  if (now?.description === description && !store.change(id, { description: "" })) {
    return err(new NotLinked("任務現在不能修改。"));
  }
  void store.flush();
  return ok(undefined);
};
