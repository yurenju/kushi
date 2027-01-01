import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { match, unreachable } from "@kushi/core/lib/result/index.ts";
import { type UnsyncedFile, type UnsyncedReason } from "@kushi/core/sync/index.ts";
import { LARGE_BATCH, type LastingTrouble, type Progress } from "../../adapters/remote-vault.ts";
import type { RemoteView } from "../vault/remote-status.ts";
import { tooLargeLabel } from "../size-text.ts";
import { syncStatusMessages } from "./sync-status.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/**
 * Where a remote vault's sync stands, as the top bar's sync status shows it
 * (SyncStatus in docs/design-system.md).
 */
export type SyncState =
  | { readonly _tag: "Synced" }
  /** Sending or receiving; with `transfer`, 20 files or more, how far they have gone (同步中 n%). */
  | { readonly _tag: "Syncing"; readonly transfer?: Progress }
  /**
   * The first download into a folder on this computer (the Local Copy), `done`
   * of `total` files; with `up`, the first upload of a folder's files into an
   * empty vault (上傳中).
   */
  | {
      readonly _tag: "Downloading";
      readonly done: number;
      readonly total: number;
      readonly up?: boolean;
    }
  | ({ readonly _tag: "Importing" } & ImportProgress)
  | { readonly _tag: "Offline"; readonly pending: number }
  /** The server takes no request of this device until `trouble` is put right; `pending` changes wait here. */
  | { readonly _tag: "Refused"; readonly trouble: LastingTrouble; readonly pending: number }
  /** The folder on this computer the vault syncs to waits for the browser's permission again. */
  | { readonly _tag: "NeedsPermission" }
  /**
   * Synced, but for `files`, too large for the server (已同步 · n 個檔案沒同步);
   * syncing again, how far 20 files or more have gone, for the details.
   */
  | {
      readonly _tag: "Unsynced";
      readonly files: readonly UnsyncedFile[];
      readonly transfer?: Progress;
    }
  /**
   * The server failed on `failed` of `files` (n 個檔案同步失敗), tried again
   * at `retryAt`; the rest of `files` are too large.
   */
  | {
      readonly _tag: "SyncFailed";
      readonly failed: number;
      readonly files: readonly UnsyncedFile[];
      readonly retryAt?: Date;
      /** Trying again, how far 20 files or more have gone, for the details. */
      readonly transfer?: Progress;
    };

/** How far an import into the vault has come (匯入中). */
export type ImportProgress = {
  /** What was dropped: `count` files and folders, the first called `name`. */
  readonly source: { readonly name: string; readonly count: number };
  /** How many files are written or given up on, of `total`. */
  readonly done: number;
  readonly total: number;
};

/** How far `progress` has come, in whole percent, 100 only once every file is done. */
export const percentOf = (progress: { readonly done: number; readonly total: number }): number =>
  progress.total === 0 ? 0 : Math.floor((progress.done / progress.total) * 100);

const percentText = (progress: { readonly done: number; readonly total: number }): string =>
  t.number(percentOf(progress) / 100, { style: "percent" });

/** How a state shows: quiet ones fade with the top bar, `warn` ones stay while immersed. */
export type SyncTone = "quiet" | "warn";

/** The files the server failed on, first, then the ones too large; each by path. */
const failedFirst = (files: readonly UnsyncedFile[]): UnsyncedFile[] => [
  ...files.filter((file) => file.reason._tag === "ServerFailed"),
  ...files.filter((file) => file.reason._tag !== "ServerFailed"),
];

/** Whether changes are being sent or received, or wait to be, rather than the two sides only compared. */
export const isChanging = (remote: RemoteView): boolean =>
  remote.transferring || remote.pending > 0;

/**
 * The state `remote` is in, `importing` into it or not: a server that takes
 * nothing from this device wins over everything else, as nothing goes on
 * before that is put right, then a folder waiting for permission, then offline. Files that did not
 * sync stay shown while it syncs again.
 */
export const syncStateOf = (remote: RemoteView, importing?: ImportProgress): SyncState => {
  if (remote.trouble !== undefined) {
    return { _tag: "Refused", trouble: remote.trouble, pending: remote.pending };
  }
  if (remote.needsPermission === true) return { _tag: "NeedsPermission" };
  if (!remote.online) return { _tag: "Offline", pending: remote.pending };
  if (remote.download !== undefined) return { _tag: "Downloading", ...remote.download };
  if (importing !== undefined) return { _tag: "Importing", ...importing };
  const shownTransfer =
    remote.transfer !== undefined && remote.transfer.total >= LARGE_BATCH
      ? { transfer: remote.transfer }
      : {};
  const unsynced = remote.unsynced ?? [];
  const failed = unsynced.filter((file) => file.reason._tag === "ServerFailed").length;
  if (failed > 0) {
    return {
      _tag: "SyncFailed",
      failed,
      files: failedFirst(unsynced),
      ...(remote.retryAt === undefined ? {} : { retryAt: remote.retryAt }),
      ...shownTransfer,
    };
  }
  if (unsynced.length > 0) return { _tag: "Unsynced", files: unsynced, ...shownTransfer };
  if (remote.syncing || isChanging(remote)) return { _tag: "Syncing", ...shownTransfer };
  return { _tag: "Synced" };
};

const TROUBLE = {
  signedOut: syncStatusMessages.signedOut,
  outdatedServer: syncStatusMessages.outdatedServer,
  outdatedApp: syncStatusMessages.outdatedApp,
} as const satisfies Record<LastingTrouble, Message>;

/** Why the server takes nothing from this device, in a few words. */
export const troubleLabel = (trouble: LastingTrouble): string => t(TROUBLE[trouble]);

/** The words on the top bar. */
export const syncLabel = (state: SyncState): string => {
  switch (state._tag) {
    case "Synced":
      return t(syncStatusMessages.synced);
    case "Syncing":
      return state.transfer === undefined
        ? t(syncStatusMessages.syncing)
        : t(syncStatusMessages.syncingSoFar, { percent: percentText(state.transfer) });
    case "Downloading":
      return t(state.up === true ? syncStatusMessages.uploading : syncStatusMessages.downloading, {
        percent: percentText(state),
      });
    case "Importing":
      return t(syncStatusMessages.importing, { percent: percentText(state) });
    case "Offline":
      return state.pending === 0
        ? t(syncStatusMessages.offline)
        : t(syncStatusMessages.offlinePending, { count: state.pending });
    case "Refused":
      return troubleLabel(state.trouble);
    case "NeedsPermission":
      return t(syncStatusMessages.needsPermission);
    case "Unsynced":
      return t(syncStatusMessages.unsynced, { count: state.files.length });
    case "SyncFailed":
      return t(syncStatusMessages.failed, { count: state.failed });
    default:
      return unreachable(state);
  }
};

export const syncTone = (state: SyncState): SyncTone => {
  switch (state._tag) {
    case "Synced":
    case "Syncing":
    case "Downloading":
    case "Importing":
      return "quiet";
    case "Offline":
    case "Refused":
    case "NeedsPermission":
    case "Unsynced":
    case "SyncFailed":
      return "warn";
    default:
      return unreachable(state);
  }
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long it is, in whole units of the largest it fills. */
export type Since =
  | { readonly _tag: "JustNow" }
  | { readonly _tag: "Minutes" | "Hours" | "Days"; readonly count: number };

/** How long ago `then` was, at `now`; just now within a minute. */
export const timeSince = (then: Date, now: Date): Since => {
  const elapsed = now.getTime() - then.getTime();
  if (elapsed < MINUTE) return { _tag: "JustNow" };
  if (elapsed < HOUR) return { _tag: "Minutes", count: Math.floor(elapsed / MINUTE) };
  if (elapsed < DAY) return { _tag: "Hours", count: Math.floor(elapsed / HOUR) };
  return { _tag: "Days", count: Math.floor(elapsed / DAY) };
};

/** How long ago `then` was, at `now`, in words (`timeSince`). */
export const agoLabel = (then: Date, now: Date): string =>
  match(timeSince(then, now), {
    JustNow: () => t(syncStatusMessages.justNow),
    Minutes: ({ count }) => t(syncStatusMessages.minutesAgo, { count }),
    Hours: ({ count }) => t(syncStatusMessages.hoursAgo, { count }),
    Days: ({ count }) => t(syncStatusMessages.daysAgo, { count }),
  });

/** Why the server's failure keeps a file from syncing, which it is tried again at `at`. */
const serverFailedUntil = (at: Date, now: Date): string => {
  const seconds = Math.max(0, Math.ceil((at.getTime() - now.getTime()) / 1000));
  return seconds < 60
    ? t(syncStatusMessages.serverFailedSeconds, { count: seconds })
    : t(syncStatusMessages.serverFailedMinutes, { count: Math.ceil(seconds / 60) });
};

/**
 * Why a file did not sync, as its row in the details says it; with `retry`,
 * when it is tried again (`at`) counted from `now`, else only that it is.
 */
export const reasonLabel = (
  reason: UnsyncedReason,
  retry?: { readonly at: Date | undefined; readonly now: Date },
): string => {
  switch (reason._tag) {
    case "TooLarge":
      return tooLargeLabel(reason.size, reason.limit);
    case "ServerFailed":
      return retry?.at === undefined
        ? t(syncStatusMessages.serverFailed)
        : serverFailedUntil(retry.at, retry.now);
    case "ChangedElsewhere":
      return t(syncStatusMessages.changedElsewhere);
    default:
      return unreachable(reason);
  }
};

/** The server as the details show it: its host, without the scheme. */
export const serverLabel = (origin: string): string => URL.parse(origin)?.host ?? origin;
