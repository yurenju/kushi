// How a Kushi server keeps the past (歷史版本) and what was deleted (垃圾桶):
// the rules the in-memory server and the Worker share, so both keep the same
// versions for the same writes.
import { isCanvas } from "../core/vault/index.ts";
import { taskStorePath } from "../core/tasks/task-store-path.ts";
import type { ContentHash } from "./protocol.ts";

/** How long a history version takes writes from the same device before a new one starts. */
export const HISTORY_STEP_MS = 10 * 60 * 1000;

/**
 * How long a history version of the task store (任務庫) takes writes,
 * whichever device makes them. A day is 24 hours from the version's start,
 * not a date: the server knows no time zone, and with UTC dates one day where
 * the user is could hold two versions.
 */
const TASK_STORE_STEP_MS = 24 * 60 * 60 * 1000;

/**
 * How long a history version of a canvas (白板) takes writes from the same
 * device: longer than a note's, as each holds the whole canvas, often
 * hundreds of KB, and one is drawn on for hours.
 */
const CANVAS_STEP_MS = 60 * 60 * 1000;

/** How long an attachment's old versions, a canvas's (白板) and the task store's, and a deleted file in the trash, are kept. */
export const KEPT_MS = 30 * 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How many days what was deleted at `deletedAt` can still be restored for at
 * `now`, one begun counted: 1 on the last. It is kept until `keptUntil`,
 * where that is longer than usual.
 */
export const daysLeft = (deletedAt: number, now: number, keptUntil = deletedAt + KEPT_MS): number =>
  Math.max(1, Math.ceil((keptUntil - now) / DAY_MS));

/** The newest history version of a file, as far as the rule below cares. */
export type NewestVersion = {
  /** When the version started: the write that made it. */
  readonly startedAt: number;
  /** The device that wrote it last. */
  readonly device: string;
  /** The hash of its content. */
  readonly hash: ContentHash;
  /** Whether it was saved as a file whose old text goes (`forgetsOldText`). */
  readonly passing: boolean;
};

/**
 * Whether a write to `path` by `device` at `now` starts a new history version,
 * rather than replacing the newest one: when there is none, when it started
 * more than ten minutes ago (a canvas's: an hour), or when another device
 * wrote it. So typing with autosave keeps one version per ten minutes, not
 * one per save. The task
 * store starts one a day at most: it is written with every task ticked, on
 * any device, and keeps the history of each task itself.
 *
 * A newest version that does not hold what is written over, whose hash is
 * `over`, is another file's, deleted from here before this one was moved in:
 * it is never replaced. Nor is a version that was a note's, by a canvas (白板)
 * the note was renamed to: a note's versions stay.
 */
export const startsNewVersion = (
  path: string,
  newest: NewestVersion | undefined,
  over: ContentHash | undefined,
  device: string,
  now: number,
): boolean => {
  if (newest === undefined || newest.hash !== over) return true;
  const age = now - newest.startedAt;
  if (path === taskStorePath) return age >= TASK_STORE_STEP_MS;
  if (isCanvas(path) && !newest.passing) return true;
  return newest.device !== device || age >= (isCanvas(path) ? CANVAS_STEP_MS : HISTORY_STEP_MS);
};

/**
 * Whether the old versions of the file at `path` are kept only as long as an
 * attachment's (`KEPT_MS`), though they are text: those of the files Kushi
 * itself writes again and again. A note's stay as long as the file, also once it is
 * renamed to such a file: only versions saved while it was one (`passing`) go.
 */
export const forgetsOldText = (path: string): boolean => path === taskStorePath || isCanvas(path);

/** The time before which what `KEPT_MS` keeps is gone. */
export const keptSince = (now: number): number => now - KEPT_MS;

/**
 * How long the change log (變更紀錄) keeps a change, and so the activity
 * log (活動紀錄) shows it. A cursor from before the oldest change kept is
 * CursorExpired: its client lists the vault from scratch.
 */
export const CHANGES_KEPT_MS = 90 * 24 * 60 * 60 * 1000;

/** The time before which the change log has forgotten what changed. */
export const changesKeptSince = (now: number): number => now - CHANGES_KEPT_MS;
