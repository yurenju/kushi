/** Finding the canvases (白板) and the tasks that use files about to be deleted, and which of those are published (發布), for the dialog that asks (link-check.ts). */
import { type Canvas, parseCanvas } from "@kushi/core/core/canvas/index.ts";
import type { VaultFiles } from "@kushi/core/core/links/index.ts";
import type { TasksFile } from "@kushi/core/core/tasks/index.ts";
import { isNote, type NotePath, type Vault } from "@kushi/core/core/vault/index.ts";
import {
  type CanvasAt,
  canvasesUsing,
  type Deleting,
  publishedAt,
  tasksUsing,
  type TaskUsing,
} from "@kushi/core/editor/core/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import type { TaskStore } from "../tasks/task-store.ts";
import type { OpenNotes } from "./open-notes.ts";
import { readNotes, textsOf } from "./reading-notes.ts";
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

/** What is known of the notes to delete whose articles stay on the website. */
export type PublishedFound = {
  readonly notes: readonly NotePath[];
  /** How many notes could not be read: whether they are published is not known. */
  readonly unread: number;
  /** Whether they can be taken down (取消發布) from here first. */
  readonly canTakeDown: boolean;
};

/** How long the server may take to answer before the notes are read instead, in milliseconds. */
const SERVER_TAKES_AT_MOST = 3000;

/** What `asked` comes to; undefined when that takes too long: a server that does not answer must not hold up the deletion. */
export const inTime = async <T>(asked: Promise<T>): Promise<T | undefined> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLong = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), SERVER_TAKES_AT_MOST);
  });
  return Promise.race([asked, tooLong]).finally(() => clearTimeout(timer));
};

/**
 * Which of the notes at `targets`, all at or below `inside`, are published
 * (發布). Those open are as they are on screen; of the rest the server tells
 * at once, whatever this device has of them, but for those with changes it has not
 * got. They are read, together, where it does not. None where the vault's server does
 * not publish.
 */
export const findPublished = async (
  { vault, capabilities: { readMany } }: VaultAdapter,
  { targets, inside }: { readonly targets: ReadonlySet<NotePath>; readonly inside: NotePath },
  {
    openNotes,
    signal,
  }: { readonly openNotes: Pick<OpenNotes, "get" | "unwrittenText">; readonly signal: AbortSignal },
): Promise<PublishedFound> => {
  const remote = remoteOf(vault);
  const shown = remote?.publishing?.getSnapshot();
  const canTakeDown = shown?.unpublishes !== false;
  if (remote === undefined || shown === undefined) return { notes: [], unread: 0, canTakeDown };
  const published: NotePath[] = [];
  const look = (path: NotePath, text: string) => {
    if (publishedAt(text) !== undefined) published.push(path);
  };
  const closed = [...targets].filter((path) => {
    const text = openNotes.get(path)?.text() ?? openNotes.unwrittenText(path);
    if (text !== undefined) look(path, text);
    return isNote(path) && text === undefined;
  });
  const asked =
    closed.length > 0 && remote.online() ? remote.publishing?.inside(inside) : undefined;
  const answer = asked && (await inTime(asked));
  const told = answer && new Set(answer);
  const toRead = told === undefined ? closed : closed.filter(remote.waits);
  if (told !== undefined) {
    published.push(...closed.filter((path) => told.has(path) && !remote.waits(path)));
  }
  const { notes, unread } = await textsOf(vault, readMany, toRead, signal);
  for (const { path, text } of notes) look(path, text);
  return { notes: published, unread, canTakeDown };
};
