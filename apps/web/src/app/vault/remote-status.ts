import { useCallback, useSyncExternalStore } from "react";
import type { NotePath, Vault } from "@kushi/core/core/vault/index.ts";
import { LANGUAGE_PARAMETER, type Message } from "@kushi/core/lib/i18n/index.ts";
import type { UnsyncedFile } from "@kushi/core/sync/index.ts";
import {
  type LastingTrouble,
  type OfflineAccess,
  type Progress,
  remoteOf,
  type RemoteStatus,
} from "../../adapters/remote-vault.ts";
import type { Notices } from "../notice/notices.ts";
import { t } from "../../lib/i18n/index.ts";
import { isBeingMoved, useMovesUnderWay } from "./moves.ts";
import { useVault } from "./vault-context.ts";
import { entryMenuMessages } from "./entry-menu.messages.ts";

/**
 * What the screen shows of a remote vault: the connection, how its sync
 * stands, and 離線存取 on this device.
 */
export type RemoteView = {
  readonly online: boolean;
  /** Why the server takes no request of this device, where it does not. */
  readonly trouble?: LastingTrouble;
  /** Whether its server can do what the trash page (垃圾桶) needs; absent while that is not known. */
  readonly hasTrashPage?: boolean;
  /** Whether its server tells what the change history (修改紀錄) needs; absent while that is not known. */
  readonly hasChangeHistory?: boolean;
  /** How many changes wait to be sent. */
  readonly pending: number;
  readonly syncing: boolean;
  /** Whether a change is on its way now, not only the two sides compared. */
  readonly transferring: boolean;
  readonly lastSynced: Date | undefined;
  /** The server's origin, where it is known. */
  readonly server: string | undefined;
  /** The vault's ID on that server, where it is known. */
  readonly vaultId?: string;
  readonly offlineAccess: OfflineAccess;
  readonly setOfflineAccess: (access: OfflineAccess) => void;
  /** Syncs the vault to a folder on this computer; absent where the browser cannot. */
  readonly syncToFolder?: NonNullable<RemoteStatus["syncToFolder"]>;
  /** The folder on this computer the vault syncs to, by name; undefined when none. */
  readonly localFolder?: string;
  /** Whether the first sync with that folder is still to be done; renaming waits for it. */
  readonly firstSyncPending?: boolean;
  /** How far the first download into that folder has gone, while it goes on. */
  readonly download?: Progress;
  /** How far a sync after the first has gone, while it goes on. */
  readonly transfer?: Progress;
  /** Whether that folder waits for the browser's permission again (同步暫停：需要許可). */
  readonly needsPermission?: boolean;
  /** Asks for that folder again; the vault read and written there once allowed. */
  readonly allowFolder?: NonNullable<RemoteStatus["allowFolder"]>;
  /** Stops syncing to that folder (停止同步); absent when the vault syncs to none. */
  readonly stopSync?: NonNullable<RemoteStatus["stopSync"]>;
  /** The files the last sync to that folder left unsynced (沒同步的檔案), and why. */
  readonly unsynced?: readonly UnsyncedFile[];
  /** When the files the server failed on are tried again; absent when none wait. */
  readonly retryAt?: Date;
  /** Syncs now, not waiting for the next try (現在再試). */
  readonly retryNow?: () => void;
};

const noSubscription = () => () => undefined;

/** `vault`'s remote status as it is now; undefined when the vault is not remote. */
export const remoteViewOf = (vault: Vault): RemoteView | undefined => {
  const remote: RemoteStatus | undefined = remoteOf(vault);
  if (remote === undefined) return undefined;
  const download = remote.download?.();
  const transfer = remote.transfer?.();
  const unsynced = remote.unsynced?.();
  const retryAt = remote.retryAt?.();
  const trouble = remote.trouble?.();
  const hasTrashPage = remote.hasTrashPage?.();
  const hasChangeHistory = remote.hasChangeHistory?.();
  return {
    online: remote.online(),
    ...(trouble === undefined ? {} : { trouble }),
    ...(hasTrashPage === undefined ? {} : { hasTrashPage }),
    ...(hasChangeHistory === undefined ? {} : { hasChangeHistory }),
    pending: remote.pending(),
    syncing: remote.syncing(),
    transferring: remote.transferring(),
    lastSynced: remote.lastSynced(),
    server: remote.server,
    ...(remote.vaultId === undefined ? {} : { vaultId: remote.vaultId }),
    offlineAccess: remote.offlineAccess(),
    setOfflineAccess: remote.setOfflineAccess,
    ...(remote.syncToFolder === undefined ? {} : { syncToFolder: remote.syncToFolder }),
    ...(remote.localFolder === undefined ? {} : { localFolder: remote.localFolder }),
    ...(remote.firstSyncDone?.() === false ? { firstSyncPending: true } : {}),
    ...(download === undefined ? {} : { download }),
    ...(transfer === undefined ? {} : { transfer }),
    ...(remote.needsPermission?.() === true ? { needsPermission: true } : {}),
    ...(remote.allowFolder === undefined ? {} : { allowFolder: remote.allowFolder }),
    ...(remote.stopSync === undefined ? {} : { stopSync: remote.stopSync }),
    ...(unsynced === undefined || unsynced.length === 0 ? {} : { unsynced }),
    ...(retryAt === undefined ? {} : { retryAt }),
    ...(remote.retryNow === undefined ? {} : { retryNow: remote.retryNow }),
  };
};

/**
 * `vault`'s remote status, kept current; undefined when the vault is not
 * remote (a folder on this computer), which is always online.
 */
export const useRemoteStatus = (vault: Vault): RemoteView | undefined => {
  const remote: RemoteStatus | undefined = remoteOf(vault);
  const subscribe = useCallback(
    (listener: () => void) => remote?.subscribe(listener) ?? noSubscription(),
    [remote],
  );
  // One string, so the snapshot compares equal while nothing changed.
  const snapshot = useSyncExternalStore(subscribe, () =>
    remote === undefined
      ? ""
      : [
          remote.online(),
          remote.trouble?.(),
          remote.hasTrashPage?.(),
          remote.hasChangeHistory?.(),
          remote.pending(),
          remote.syncing(),
          remote.transferring(),
          remote.lastSynced()?.getTime(),
          remote.offlineAccess(),
          remote.firstSyncDone?.(),
          remote.download?.()?.done,
          remote.download?.()?.total,
          remote.transfer?.()?.done,
          remote.transfer?.()?.total,
          remote.needsPermission?.(),
          JSON.stringify(remote.unsynced?.() ?? []),
          remote.retryAt?.()?.getTime(),
        ].join(" "),
  );
  return snapshot === "" ? undefined : remoteViewOf(vault);
};

/**
 * Why renaming and moving are off: offline, until the first sync with the
 * folder on this computer is done, for an unsynced file (沒同步的檔案), or
 * for a folder with one in it.
 */
export type RenamingOff = "offline" | "firstSync" | "unsynced" | "unsyncedInside";

/** The same, or that it is being renamed or moved already (`useWhyRenamingOff`). */
export type RenamingOffNow = RenamingOff | "underWay";

/** Each reason at the end of a menu, and as a sentence of its own. */
const RENAMING_OFF = {
  offline: { inMenu: entryMenuMessages.offline, said: entryMenuMessages.offlineSaid },
  firstSync: { inMenu: entryMenuMessages.firstSync, said: entryMenuMessages.firstSyncSaid },
  unsynced: { inMenu: entryMenuMessages.unsynced, said: entryMenuMessages.unsyncedSaid },
  underWay: { inMenu: entryMenuMessages.underWay, said: entryMenuMessages.underWaySaid },
  unsyncedInside: {
    inMenu: entryMenuMessages.unsyncedInside,
    said: entryMenuMessages.unsyncedInsideSaid,
  },
} as const satisfies Record<RenamingOffNow, { inMenu: Message; said: Message }>;

/**
 * Why the file or folder at `path` cannot be renamed or moved now; undefined
 * when it can. The server of a remote vault (`remote`,
 * undefined for a folder on this computer) renames, so it must be reached
 * (ADR 0011), and hold what is renamed: a Local Copy's first sync is done,
 * and nothing there is unsynced. Without `path`, what holds for every file.
 */
export const whyRenamingOff = (
  remote: RemoteView | undefined,
  path?: NotePath,
): RenamingOff | undefined => {
  if (remote === undefined) return undefined;
  if (!remote.online) return "offline";
  if (remote.firstSyncPending === true) return "firstSync";
  const at = path?.normalize("NFC");
  const unsynced = (remote.unsynced ?? []).map((file) => file.path);
  if (at === undefined) return undefined;
  if (unsynced.includes(at)) return "unsynced";
  return unsynced.some((file) => file.startsWith(`${at}/`)) ? "unsyncedInside" : undefined;
};

/** `why` it cannot be, as menus say it. */
export const renamingOffInMenu = (why: RenamingOffNow | undefined): string | undefined =>
  why && t(RENAMING_OFF[why].inMenu);

/** `why` it cannot be, as a sentence of its own. */
export const renamingOffSaid = (why: RenamingOffNow): string => t(RENAMING_OFF[why].said);

/** Why it cannot (`whyRenamingOff`), as menus say it. */
export const renamingOff = (remote: RemoteView | undefined, path?: NotePath): string | undefined =>
  renamingOffInMenu(whyRenamingOff(remote, path));

/** Tells why what is at a path in `vault` cannot be renamed or moved now: `whyRenamingOff`, or it is being so already. */
export const useWhyRenamingOffIn = (
  vault: Vault,
): ((path?: NotePath) => RenamingOffNow | undefined) => {
  const remote = useRemoteStatus(vault);
  const moves = useMovesUnderWay();
  return (path) =>
    path !== undefined && isBeingMoved(moves, path) ? "underWay" : whyRenamingOff(remote, path);
};

/** The same (`useWhyRenamingOffIn`), of the open vault. */
export const useWhyRenamingOff = () => useWhyRenamingOffIn(useVault());

/** Says why renaming and moving are off (`whyRenamingOff`), in a notice that goes by itself. */
export const showRenamingOff = (notices: Notices, why: RenamingOffNow): void =>
  notices.show({ key: "renaming-off", tone: "info", text: renamingOffSaid(why) });

/**
 * The account page (帳號頁) on `server`, where the account, passkeys, grants
 * and keys are managed, in the interface's language.
 */
export const accountPageAddress = (server: string): string => {
  const address = new URL("/account", server);
  address.searchParams.set(LANGUAGE_PARAMETER, t.language());
  return address.href;
};
