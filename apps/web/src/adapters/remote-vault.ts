// What a vault in remote mode (遠端模式) tells the app beyond the `Vault`
// minimum: whether its server can be reached now, how its sync stands, and
// how much of it this device keeps (離線存取). The app asks for it by its
// presence, never by the kind of adapter.
import type { FileVersion, NoteFile, NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import type { DiagnosticId, NOTE_SOURCES, VaultPlace } from "@kushi/core/sync/diagnostics/index.ts";
import type { ReadActivity, ReportEvent } from "@kushi/core/sync/protocol.ts";
import type { UnsyncedFile } from "@kushi/core/sync/mirror.ts";
import type { EventsSource } from "./events-source.ts";
import type { PublishingSource } from "./publishing-source.ts";

/** Stops what a subscription started. */
export type Unsubscribe = () => void;

/**
 * Offline Access (離線存取): how much of a remote vault this device keeps.
 * `opened`, the notes seen, opened or shown with a preview (預覽) in the note
 * list (the local cache, 本機快取), is the default;
 * `browser` keeps every note's text in this browser; `folder` syncs the
 * vault to a folder on this computer (the Local Copy, 本機副本).
 */
export type OfflineAccess = "opened" | "browser" | "folder";

/**
 * How far a long piece of work has gone: `done` of `total` files; `up` when
 * it uploads a folder's files rather than downloading the vault into it.
 */
export type Progress = { readonly done: number; readonly total: number; readonly up?: boolean };

/**
 * How many files make a sync long enough to tell how far it has gone (同步中
 * n%). The top bar shows it from then on, and a Local Copy with as many to
 * sync goes through them in one full sync, which counts them, rather than
 * one by one, which rewrites the whole sync state for each.
 */
export const LARGE_BATCH = 20;

/** What a folder on this computer would upload into an empty vault, and what it leaves out. */
export type FolderToUpload = {
  /** The folder's name. */
  readonly folder: string;
  readonly notes: number;
  readonly others: number;
  /** How many files and folders the rules leave out, and the first few names. */
  readonly leftOut: number;
  readonly leftOutNames: readonly string[];
  /** Whether the folder has its own `.kushi/ignore`, which is kept. */
  readonly hasRules: boolean;
};

/** A vault read and written in a folder on this computer, synced with the server. */
export type SyncedAdapter = VaultAdapter & { readonly vault: RemoteVault };

/**
 * What came of syncing to a folder on this computer: the vault, now read
 * and written in that folder (open it in place of the one open now); the
 * picker closed; a folder holding files while the vault is empty, which
 * `upload` binds and syncs once confirmed; or a folder that cannot be
 * synced with the vault: both hold files, or it is bound to another vault.
 */
export type SyncToFolderOutcome =
  | { readonly _tag: "Synced"; readonly adapter: SyncedAdapter }
  | { readonly _tag: "Cancelled" }
  | {
      readonly _tag: "UploadExisting";
      readonly survey: FolderToUpload;
      readonly upload: () => AsyncResult<SyncedAdapter, SyncToFolderFailed>;
    }
  | { readonly _tag: "NotEmpty"; readonly folder: string };

/** 離線存取 other than syncing to a folder on this computer: what a vault keeps once it stops. */
export type BrowserOfflineAccess = Exclude<OfflineAccess, "folder">;

/** Stopping the sync to the folder on this computer failed: `.kushi/local/` could not be deleted. */
export class StopSyncFailed {
  readonly _tag = "StopSyncFailed";
  constructor(readonly cause: unknown) {}
}

/** The folder picker or the folder failed. */
export class SyncToFolderFailed {
  readonly _tag = "SyncToFolderFailed";
  constructor(readonly cause: unknown) {}
}

/** What getting this device and the server in line came to (`RemoteStatus.settle`). */
export type Settled = {
  /** Whether the server was reached and all it has came here. */
  readonly reached: boolean;
  /** The files not alike on both sides all the same: not sent, too large, or not to be held here. */
  readonly apart: ReadonlySet<NotePath>;
  /**
   * The notes on the server that may link to what was asked about, this
   * device having them or not; undefined when the server cannot tell.
   */
  readonly linking: readonly NotePath[] | undefined;
};

/** How a remote vault stands with its server, and the settings it offers. */
export interface RemoteStatus {
  /**
   * Whether the server can be reached, as far as the vault knows: its last
   * request got through and the browser has not said it went offline.
   * Offline, the vault is still read and written; renaming and moving wait.
   */
  readonly online: () => boolean;
  /** How many changes made here wait to be sent to the server (待送). */
  readonly pending: () => number;
  /** Whether a change made here to the file at `path` waits to be sent. */
  readonly waits: (path: NotePath) => boolean;
  /**
   * Has this device and the server hold the same, as far as they can: sends
   * what waits and takes in what the server has. Tells how that went, and
   * which notes there may link to any of the files at `targets`.
   */
  readonly settle: (targets: readonly NotePath[]) => Promise<Settled>;
  /** Whether changes are being sent or the file list brought up to date now. */
  readonly syncing: () => boolean;
  /**
   * Whether a change is on its way now, to the server or from it, rather
   * than the two only being compared; what waits to be sent is `pending`.
   */
  readonly transferring: () => boolean;
  /** When the vault last matched the server with nothing waiting; undefined before that. */
  readonly lastSynced: () => Date | undefined;
  /** The server's origin, where it is known. */
  readonly server: string | undefined;
  /** The vault's ID on that server, where it is known. */
  readonly vaultId?: string;
  /**
   * The events (行程) of the Google Calendar linked to the account on that
   * server, the same in each of its vaults. Absent where nothing gives them.
   */
  readonly calendarEvents?: EventsSource;
  /** Publishes the vault's notes through that server (發布). Absent where nothing does. */
  readonly publishing?: PublishingSource;
  /** How much of the vault this device keeps, for opening notes offline. */
  readonly offlineAccess: () => OfflineAccess;
  /** Sets how much of the vault this device keeps, and keeps that much from now on. */
  readonly setOfflineAccess: (access: OfflineAccess) => void;
  /**
   * Asks for a folder on this computer and syncs the vault to it from now on
   * (同步到電腦上的目錄). Needs a user gesture. Absent where the browser
   * cannot pick a folder.
   */
  readonly syncToFolder?: () => AsyncResult<SyncToFolderOutcome, SyncToFolderFailed>;
  /** The name of the folder on this computer the vault syncs to; absent when it syncs to none. */
  readonly localFolder?: string;
  /**
   * Whether the folder on this computer the vault syncs to waits for the
   * browser's permission again (同步暫停：需要許可), as after Chrome
   * restarts: the vault is read and written on the server meanwhile.
   */
  readonly needsPermission?: () => boolean;
  /**
   * Asks the browser for the folder again (needs a user gesture); once it is
   * given and the changes made meanwhile have reached the server, the vault
   * read and written in the folder (open it in place of the one open now).
   * Undefined when the person refused.
   */
  readonly allowFolder?: () => Promise<SyncedAdapter | undefined>;
  /**
   * Stops syncing to the folder on this computer (停止同步): its files stay,
   * `.kushi/local/` goes, and the vault keeps `access` from now on; gives
   * the vault as it opens now (open it in place of the one open now).
   */
  readonly stopSync?: (access: BrowserOfflineAccess) => AsyncResult<SyncedAdapter, StopSyncFailed>;
  /**
   * Whether the first sync with the folder on this computer is done; until
   * then renaming and moving wait. Absent when the vault syncs to none.
   */
  readonly firstSyncDone?: () => boolean;
  /**
   * Reads the file at `path` from the folder on this computer alone, never
   * from the server as `readBytes` does until the first sync is done: for
   * what can wait until the sync brings the file down. Absent when the vault
   * syncs to none.
   */
  readonly readInFolder?: Vault["readBytes"];
  /** How far the first download into the folder has gone; undefined when none is going on. */
  readonly download?: () => Progress | undefined;
  /** How far a sync into the folder after the first has gone; undefined when none is going on. */
  readonly transfer?: () => Progress | undefined;
  /**
   * The files the last sync to the folder on this computer left unsynced
   * (沒同步的檔案), and why: too large for the server, or the server failed
   * on them. The rest synced all the same.
   */
  readonly unsynced?: () => readonly UnsyncedFile[];
  /** When the files the server failed on are tried again; undefined when none wait. */
  readonly retryAt?: () => Date | undefined;
  /** Syncs now, not waiting for the next try (現在再試). */
  readonly retryNow?: () => void;
  /**
   * The SHA-256 (lowercase hex) of each file as the server last listed it,
   * by path; a file not listed yet, or with a change waiting to be sent, is
   * left out. Lets an import tell the same content without downloading.
   */
  readonly hashes?: () => ReadonlyMap<NotePath, string>;
  /**
   * Gives the SHA-256 (lowercase hex) of the file at a path as this device and the
   * server last both had it; undefined while a change made here waits to be sent.
   * It is asked for once for all the files looked at together.
   */
  readonly hashesNow: () => (path: NotePath) => string | undefined;
  /**
   * A page of the vault's activity log (活動紀錄) on the server, newest
   * first (see `ServerVault.activity`). Absent where there is none.
   */
  readonly activity?: ReadActivity;
  /**
   * Reports (回報) to the vault's activity log what only this device knows,
   * as an import's result; kept while the server cannot be reached, and
   * sent once it can. Absent where there is no activity log.
   */
  readonly report?: (event: ReportEvent) => void;
  /**
   * Where the text of `file`, as `readNote` gave it, came from, for the
   * Diagnostic Log (診斷紀錄): the server, the local cache, the changes
   * waiting to be sent, or the folder on this computer. Undefined for a file
   * this vault did not give.
   */
  readonly noteFrom?: (file: NoteFile) => (typeof NOTE_SOURCES)[number] | undefined;
  /**
   * Whether links were rewritten, for a rename made elsewhere, in what was
   * written here as `version` of the file at `path` (衝突時重做改寫連結): the
   * file has them, and its writer does not until it reads the file again.
   * They are made again on whatever it writes over that version meanwhile.
   */
  readonly rewroteLinks?: (path: NotePath, version: FileVersion) => boolean;
  /**
   * The writer of `version` has read the file since, those links included:
   * they are not made again on what it writes. Gives the version it is to
   * write over from now on.
   */
  readonly tookRewrites?: (path: NotePath, version: FileVersion) => FileVersion;
  /**
   * Calls `listener` with each move of a file or a folder made elsewhere, as
   * the server tells of it (while the vault is watched), before the vault's
   * watchers are told of what changed.
   */
  readonly watchMoves?: (listener: (from: NotePath, to: NotePath) => void) => Unsubscribe;
  /**
   * The same vault, with its capabilities, whose requests to the server are
   * told as part of the operation with this ID in the Diagnostic Log: what it
   * does is the same. Absent where that is not told apart.
   */
  readonly inOperation?: (operation: DiagnosticId) => SyncedAdapter;
  /** Calls `listener` whenever anything above may have changed. */
  readonly subscribe: (listener: () => void) => Unsubscribe;
}

/** A vault in remote mode. */
export type RemoteVault = Vault & { readonly remote: RemoteStatus };

const isRemote = (vault: Vault): vault is RemoteVault => "remote" in vault;

/** The remote status of `vault`; undefined for a vault that is not remote (a local folder). */
export const remoteOf = (vault: Vault): RemoteStatus | undefined =>
  isRemote(vault) ? vault.remote : undefined;

/** Whether `vault` is on a server that cannot be reached now. */
export const isOffline = (vault: Vault): boolean => remoteOf(vault)?.online() === false;

/**
 * `adapter` for the operation with this ID in the Diagnostic Log
 * (`RemoteStatus.inOperation`); itself when nothing is recorded, or when it
 * does not tell operations apart.
 */
export const adapterIn = (
  adapter: VaultAdapter,
  operation: DiagnosticId | undefined,
): VaultAdapter =>
  operation === undefined
    ? adapter
    : (remoteOf(adapter.vault)?.inOperation?.(operation) ?? adapter);

/** `vault` for the operation with this ID, as `adapterIn` gives it. */
export const vaultIn = (vault: Vault, operation: DiagnosticId | undefined): Vault =>
  adapterIn({ vault, capabilities: {} }, operation).vault;

/** Where the events of the Diagnostic Log about `vault` go: to its server, or nowhere (本機模式). */
export const placeOf = (vault: Vault): VaultPlace => {
  const remote = remoteOf(vault);
  return remote?.server === undefined || remote.vaultId === undefined
    ? {}
    : { server: remote.server, vault: remote.vaultId };
};
