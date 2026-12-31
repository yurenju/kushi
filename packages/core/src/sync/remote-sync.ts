// What a vault in remote mode (遠端模式) tells whoever reads and writes it,
// beyond the `Vault` minimum: whether its server can be reached, and the
// renames made elsewhere. It is asked for by its presence, never by the kind
// of adapter; what else it tells, only the app asks for (`RemoteStatus`).
import type { FileVersion, NotePath, Vault } from "../core/vault/index.ts";
import type { Unsubscribe, VaultAdapter } from "./capabilities.ts";
import type { DiagnosticId } from "./diagnostics/index.ts";

/** How a remote vault stands with its server, as those who read and write its files need it. */
export interface RemoteSync {
  /**
   * Whether the server can be reached, as far as the vault knows: its last
   * request got through and the browser has not said it went offline.
   * Offline, the vault is still read and written; renaming and moving wait.
   */
  readonly online: () => boolean;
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
  readonly inOperation?: (operation: DiagnosticId) => VaultAdapter;
  /** Calls `listener` whenever anything of its remote status may have changed. */
  readonly subscribe: (listener: () => void) => Unsubscribe;
}

/** How the files of a remote vault stand with its server, as what goes by what the server has needs it: publishing (發布). */
export interface RemoteFiles extends RemoteSync {
  /** Whether a change made here to the file at `path` waits to be sent. */
  readonly waits: (path: NotePath) => boolean;
  /** Whether changes are being sent or the file list brought up to date now. */
  readonly syncing: () => boolean;
  /**
   * Gives the SHA-256 (lowercase hex) of the file at a path as this device and the
   * server last both had it; undefined while a change made here waits to be sent.
   * It is asked for once for all the files looked at together.
   */
  readonly hashesNow: () => (path: NotePath) => string | undefined;
}

const isSynced = (vault: Vault): vault is Vault & { readonly remote: RemoteSync } =>
  "remote" in vault;

/** What `vault` tells of its server; undefined for a vault that is not remote (a local folder). */
export const remoteSyncOf = (vault: Vault): RemoteSync | undefined =>
  isSynced(vault) ? vault.remote : undefined;

/**
 * `adapter` for the operation with this ID in the Diagnostic Log
 * (`RemoteSync.inOperation`); itself when nothing is recorded, or when it
 * does not tell operations apart.
 */
export const adapterIn = (
  adapter: VaultAdapter,
  operation: DiagnosticId | undefined,
): VaultAdapter =>
  operation === undefined
    ? adapter
    : (remoteSyncOf(adapter.vault)?.inOperation?.(operation) ?? adapter);

/** `vault` for the operation with this ID, as `adapterIn` gives it. */
export const vaultIn = (vault: Vault, operation: DiagnosticId | undefined): Vault =>
  adapterIn({ vault, capabilities: {} }, operation).vault;

/**
 * Calls `reached` each time the server of `vault` can be reached again.
 * Returns a function that stops it.
 */
export const onReachedAgain = (vault: Vault, reached: () => void): (() => void) => {
  const remote = remoteSyncOf(vault);
  let online = remote?.online();
  const unsubscribe = remote?.subscribe(() => {
    const now = remote.online();
    if (now === online) return;
    online = now;
    if (now) reached();
  });
  return () => unsubscribe?.();
};
