// What a vault in remote mode (遠端模式) tells the app beyond the `Vault`
// minimum: whether its server can be reached now, how its sync stands, and
// how much of it this device keeps (離線存取). The app asks for it by its
// presence, never by the kind of adapter.
import type { NoteFile, NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import type { RemoteFiles } from "@kushi/core/sync/remote-sync.ts";
import type { NOTE_SOURCES, VaultPlace } from "@kushi/core/sync/diagnostics/index.ts";
import type { ReadActivity, ReportEvent } from "@kushi/core/sync/protocol.ts";
import type { UnsyncedFile } from "@kushi/core/sync/mirror.ts";
import type { ServerHistory } from "@kushi/core/sync/server-history.ts";
import type { ServerTrash } from "@kushi/core/sync/server-trash.ts";
import type { Deletion } from "@kushi/core/sync/server-vaults.ts";
import type { EventsSource } from "./events-source.ts";
import type { PublishingSource } from "./publishing-source.ts";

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

/**
 * Why a Kushi server takes no request of this device, until that is put
 * right: it speaks an older protocol than this Kushi (outdatedServer) or a
 * newer one (outdatedApp), or it no longer accepts this device's sign-in.
 */
export type LastingTrouble = "outdatedServer" | "outdatedApp" | "signedOut";

/** Whether the server signed in to still takes this device's requests. */
export type ServerStanding = {
  /** Why it does not; undefined as far as is known. */
  readonly trouble: () => LastingTrouble | undefined;
  /** When this vault was deleted there, and can be restored (最近刪除的筆記庫); undefined as far as is known. */
  readonly deleted?: () => Deletion | undefined;
  /** Whether the server is new enough for the trash page (垃圾桶); undefined while that is not known. */
  readonly hasTrashPage?: () => boolean | undefined;
  /** Whether the server is new enough for the change history (修改紀錄); undefined while that is not known. */
  readonly hasChangeHistory?: () => boolean | undefined;
  /** Calls `listener` whenever that may have changed. Returns a function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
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
export interface RemoteStatus extends RemoteFiles {
  /** How many changes made here wait to be sent to the server (待送). */
  readonly pending: () => number;
  /**
   * Has this device and the server hold the same, as far as they can: sends
   * what waits and takes in what the server has. Tells how that went, and
   * which notes there may link to any of the files at `targets`.
   */
  readonly settle: (targets: readonly NotePath[]) => Promise<Settled>;
  /**
   * Whether a change is on its way now, to the server or from it, rather
   * than the two only being compared; what waits to be sent is `pending`.
   */
  readonly transferring: () => boolean;
  /**
   * Why the server takes no request of this device: the vault is read as
   * this device has it, and changes wait here. Absent where that is not known.
   */
  readonly trouble?: ServerStanding["trouble"];
  /**
   * When the vault was deleted from the server, where it can be restored
   * (最近刪除的筆記庫): changes wait here as when it cannot be reached, and a
   * folder on this computer no longer syncs. Absent where that is not known.
   */
  readonly deleted?: ServerStanding["deleted"];
  /**
   * Whether the server can do what the trash page (垃圾桶) needs; undefined
   * while that is not known, and absent where nothing tells.
   */
  readonly hasTrashPage?: ServerStanding["hasTrashPage"];
  /** The same, of the change history (修改紀錄). */
  readonly hasChangeHistory?: ServerStanding["hasChangeHistory"];
  /** The versions of the vault's files the server keeps. Absent where there are none. */
  readonly history?: ServerHistory;
  /** The files deleted from the vault, kept on the server for 30 days. Absent where there are none. */
  readonly trash?: ServerTrash;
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
}

/** A vault in remote mode. */
export type RemoteVault = Vault & { readonly remote: RemoteStatus };

const isRemote = (vault: Vault): vault is RemoteVault => "remote" in vault;

/** The remote status of `vault`; undefined for a vault that is not remote (a local folder). */
export const remoteOf = (vault: Vault): RemoteStatus | undefined =>
  isRemote(vault) ? vault.remote : undefined;

/** Whether `vault` is on a server that cannot be reached now. */
export const isOffline = (vault: Vault): boolean => remoteOf(vault)?.online() === false;

/** Where the events of the Diagnostic Log about `vault` go: to its server, or nowhere (本機模式). */
export const placeOf = (vault: Vault): VaultPlace => {
  const remote = remoteOf(vault);
  return remote?.server === undefined || remote.vaultId === undefined
    ? {}
    : { server: remote.server, vault: remote.vaultId };
};

/** What `standing` has a vault tell of its server, as `RemoteStatus` has it. */
export const standingOf = ({
  trouble,
  deleted,
  hasTrashPage,
  hasChangeHistory,
}: ServerStanding): Pick<
  RemoteStatus,
  "trouble" | "deleted" | "hasTrashPage" | "hasChangeHistory"
> => ({
  trouble,
  ...(hasTrashPage === undefined ? {} : { hasTrashPage }),
  ...(hasChangeHistory === undefined ? {} : { hasChangeHistory }),
  ...(deleted === undefined ? {} : { deleted }),
});
