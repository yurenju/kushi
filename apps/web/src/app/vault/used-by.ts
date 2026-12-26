/** Finding the canvases (白板) and the tasks that use files about to be deleted, for the dialog that asks (link-check.ts). */
import { type Canvas, parseCanvas } from "@kushi/core/core/canvas/index.ts";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import type { TasksFile } from "@kushi/core/core/tasks/index.ts";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import {
  type CanvasAt,
  canvasesUsing,
  type Deleting,
  tasksUsing,
  type TaskUsing,
} from "@kushi/core/editor/core/index.ts";
import type { TaskStore } from "../tasks/task-store.ts";
import type { OpenNotes } from "./open-notes.ts";
import { readNotes } from "./reading-notes.ts";
import type { VaultListing } from "./vault-listing.ts";

export type CanvasesFound = {
  /** The canvases that use one of the files. */
  readonly using: readonly NotePath[];
  /** How many could not be read, or are no canvas: whether they do is not known. */
  readonly unread: number;
};

const canvasIn = (text: string): Canvas | undefined => {
  const parsed = parseCanvas(text);
  return parsed._tag === "Ok" ? parsed.value : undefined;
};

/**
 * Which of the canvases at `paths` use any of the files at `targets`: each
 * as it is on screen, or was closed with changes too large to write, and
 * read from the vault otherwise.
 */
export const findCanvasesUsing = async (
  vault: Vault,
  paths: readonly NotePath[],
  targets: ReadonlySet<NotePath>,
  {
    files,
    openNotes,
    signal,
  }: {
    readonly files: VaultFiles;
    readonly openNotes: Pick<OpenNotes, "canvasAt" | "unwrittenText">;
    readonly signal: AbortSignal;
  },
): Promise<CanvasesFound> => {
  const here = (path: NotePath): Canvas | undefined => {
    const onScreen = openNotes.canvasAt(path)?.canvas();
    if (onScreen !== undefined) return onScreen;
    const unwritten = openNotes.unwrittenText(path);
    return unwritten === undefined ? undefined : canvasIn(unwritten);
  };
  const held = paths.flatMap((path) => {
    const canvas = here(path);
    return canvas === undefined ? [] : [{ path, canvas }];
  });
  const isHeld = new Set(held.map(({ path }) => path));
  const { notes, unread, notText } = await readNotes(
    vault,
    paths.filter((path) => !isHeld.has(path)),
    { signal },
  );
  const read: CanvasAt[] = notes.flatMap(({ path, text }) => {
    const canvas = canvasIn(text);
    return canvas === undefined ? [] : [{ path, canvas }];
  });
  return {
    using: canvasesUsing(files, [...held, ...read], targets),
    unread: unread.length + notText.length + notes.length - read.length,
  };
};

/** The tasks, as far as they are known; undefined while they are not. */
const knownTasks = (store: TaskStore): TasksFile | undefined => {
  const { file, off } = store.getSnapshot();
  // Of a file from a newer Kushi, what this one makes of it is what it shows.
  const isKnown = off === undefined || (off._tag === "NewerTasksFile" && off.file !== undefined);
  return isKnown ? file : undefined;
};

/**
 * The tasks that use what is about to be deleted, with what is typed in them
 * so far; undefined when the tasks cannot be read, so it is not known. Those
 * the app has are kept up with the file, so they are read only when it has
 * none: a server that does not answer must not hold up the deletion.
 */
export const findTasksUsing = async (
  store: TaskStore,
  listing: Pick<VaultListing, "mainNotes">,
  files: VaultFiles,
  deleting: Deleting,
): Promise<readonly TaskUsing[] | undefined> => {
  const mainNotes = listing.mainNotes();
  for (const keep of store.typing) keep();
  if (knownTasks(store) === undefined) await store.read({ quiet: true });
  const file = knownTasks(store);
  return file === undefined ? undefined : tasksUsing(file, { files, mainNotes }, deleting);
};
