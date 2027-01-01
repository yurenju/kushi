import type { LocalCopyRecord } from "./local-copy-memory.ts";
import type { Vault } from "@kushi/core/core/vault/index.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import type { DeletedVault, VaultContents } from "@kushi/core/sync/server-vaults.ts";
import type { Capabilities, VaultAdapter } from "@kushi/core/sync/capabilities.ts";
import type { BrowserOfflineAccess, LastingTrouble, OfflineAccess } from "./remote-vault.ts";

/**
 * Where the app stands when it starts: the vault opened last time, ready to
 * read, or the vault list (筆記庫清單) to pick one from. The app shows only
 * these; how a source finds out (feature checks, a remembered folder, the
 * server signed in to) stays inside it.
 */
export type VaultStart =
  /** A vault ready to read, and what its adapter can do beyond the minimum. */
  | {
      readonly _tag: "Ready";
      readonly vault: Vault;
      readonly capabilities?: Capabilities;
      /**
       * Where the vault opened as this device has it, without the server:
       * resolves once the server says it is gone from there, or not within
       * reach of this sign-in any more, and never when it does not.
       */
      readonly gone?: Promise<GoneVault>;
    }
  /** The vault opened last was deleted from its server, and can be restored. */
  | { readonly _tag: "Deleted"; readonly deleted: VaultDeletedElsewhere }
  | { readonly _tag: "List"; readonly list: VaultList };

/** A vault opened as this device has it that its server turned out not to have. */
export type GoneVault = {
  /** What there is to open instead. */
  readonly list: VaultList;
  /** The app left the vault: the next start does not open it again. */
  readonly left: () => void;
};

/** A vault deleted from its server, as the device that had it open tells of it. */
export type VaultDeletedElsewhere = {
  readonly vault: DeletedVault;
  /**
   * How many files have changes made here that the server never got: restored,
   * the vault takes them; else they go with it.
   */
  readonly unsent: number;
  /** The folder on this computer it synced to, by name: the files stay, and no longer sync. */
  readonly folder?: string;
};

/** A folder on this computer the app remembers, by its name: the browser gives no path. */
export type LocalFolder = { readonly id: string; readonly name: string };

/**
 * A vault on the Kushi server signed in to, with how much of it this device
 * keeps; synced to a folder on this computer, that folder's name and when
 * it last synced.
 */
export type ServerVaultRow = VaultSummary & {
  readonly offlineAccess: OfflineAccess;
  readonly localCopy?: LocalCopyRecord;
};

/** The Kushi server signed in to: its vaults, or why it cannot be used now. */
export type ServerVaults =
  | {
      readonly _tag: "SignedIn";
      readonly server: string;
      readonly vaults: readonly ServerVaultRow[];
      /**
       * The recently deleted vaults (最近刪除的筆記庫), the last deleted first;
       * undefined where the server is too old to delete any.
       */
      readonly deleted?: readonly DeletedVault[];
    }
  | { readonly _tag: "Trouble"; readonly server: string; readonly trouble: ServerTrouble };

/** Every vault this device knows of, as the vault list shows them. */
export type VaultList = {
  /** Whether this browser can open a folder on the computer. */
  readonly canOpenFolders: boolean;
  /** The folders on this computer opened before, in the order first opened. */
  readonly folders: readonly LocalFolder[];
  /** The Kushi server signed in to; undefined when none is. */
  readonly server?: ServerVaults;
};

/** Why a Kushi server cannot be used: for a reason that lasts, or it cannot be reached now. */
export type ServerTrouble = LastingTrouble | "unreachable";

/** What stopped a sign-in before it left for the server. */
export class SignInFailed {
  readonly _tag = "SignInFailed";
  constructor(readonly reason: "invalidAddress" | Exclude<ServerTrouble, "signedOut">) {}
}

/** A request to the Kushi server failed while choosing or creating a vault. */
export class ServerRequestFailed {
  readonly _tag = "ServerRequestFailed";
  constructor(readonly cause: unknown) {}
}

/** The browser refused to delete what it keeps of the server's vaults: the device is still signed in. */
export class SignOutFailed {
  readonly _tag = "SignOutFailed";
}

/** More changes wait to be sent than the person was told of: the device is still signed in. */
export class MoreUnsent {
  readonly _tag = "MoreUnsent";
}

/** What signing out (登出) would do on this device, to tell before it is done. */
export type SignOutEffects = {
  /**
   * How many changes of each vault wait in this browser to be sent to the
   * server (待送清單), by the vault's ID: they are lost.
   */
  readonly unsent: ReadonlyMap<string, number>;
  /** The folders on this computer that vaults sync to, by name: their files stay, and no longer sync. */
  readonly folders: readonly string[];
};

/**
 * Remote mode on a Kushi server (遠端模式): signing in, then choosing the
 * vault. `start` comes back to the server signed in to last time.
 */
export interface ServerSignIn {
  /** The address the sign-in form starts with: this app's own origin, which may be a server too. */
  readonly suggestedAddress: string;
  /**
   * Checks the server at `address` and sends the browser to its sign-in
   * page; the page comes back to the app, and `start` finishes the sign-in.
   */
  readonly signIn: (address: string) => AsyncResult<void, SignInFailed>;
  /** Opens `vault` on the server signed in to, and remembers it for next time. */
  readonly choose: (vault: VaultSummary) => Promise<VaultAdapter>;
  /** Creates a vault named `name` on the server and opens it. */
  readonly create: (name: string) => AsyncResult<VaultAdapter, ServerRequestFailed>;
  /** What `vault` has in it, to tell before it is deleted. */
  readonly contents: (vault: VaultSummary) => AsyncResult<VaultContents, ServerRequestFailed>;
  /** Deletes `vault` from the server, for every device; it can be restored for 30 days. */
  readonly remove: (vault: VaultSummary) => AsyncResult<void, ServerRequestFailed>;
  /**
   * Restores a deleted `vault` as it was, and gives it: under another name
   * where another vault has taken its own. One restored already is given as it is.
   */
  readonly restore: (vault: VaultSummary) => AsyncResult<VaultSummary, ServerRequestFailed>;
  /** What to tell of `vault`, open here when it was deleted from the server; undefined when it is not. */
  readonly deletedElsewhere: (vault: VaultSummary) => Promise<VaultDeletedElsewhere | undefined>;
  /** The app left `vault`, deleted: the next start does not come back to it. */
  readonly leave: (vault: string) => void;
  /** Whether this browser can sync a vault to a folder on the computer (同步到電腦上的目錄). */
  readonly canSyncToFolder: boolean;
  /**
   * Sets how much of `vault` on the server signed in to this device keeps,
   * between the two kept in the browser. Syncing to a folder, or stopping,
   * goes through the open vault (`RemoteStatus`): it picks the folder, or
   * asks first.
   */
  readonly setOfflineAccess: (vault: VaultSummary, access: BrowserOfflineAccess) => void;
  /** What `signOut` would do now. */
  readonly signOutEffects: () => Promise<SignOutEffects>;
  /**
   * Signs this device out (登出): deletes what it keeps of the server's
   * vaults, and its sign-in, which it also gives back to the server where that
   * can be reached. Changes not sent go too, but for more than `told`, what
   * `signOutEffects` said: then nothing is done. `forget` deletes what the
   * app itself keeps of them, given the names of the folders on this computer
   * it still remembers; then the page loads again at the start, in every tab
   * but those on such a folder.
   */
  readonly signOut: (
    told: SignOutEffects["unsent"],
    forget: (localFolders: readonly string[]) => Promise<void>,
  ) => AsyncResult<void, SignOutFailed | MoreUnsent>;
}

/** What came of asking for a folder. Cancelling the picker is not an error. */
export type OpenOutcome =
  | { readonly _tag: "Opened"; readonly vault: Vault }
  | { readonly _tag: "Cancelled" };

/**
 * What came of opening a folder opened before, asking the browser to allow
 * it again where it must.
 */
export type ResumeOutcome =
  | { readonly _tag: "Resumed"; readonly vault: Vault }
  /** The person said no, or the browser would not ask: they can try again. */
  | { readonly _tag: "Denied" }
  /** The folder was deleted or moved: there is nothing to come back to. */
  | { readonly _tag: "Gone" };

/** The browser refused to open the folder picker, or it failed. */
export class OpenFailed {
  readonly _tag = "OpenFailed";
  constructor(readonly cause: unknown) {}
}

/**
 * How the app gets its vault: the app is handed one (see `createAppRouter`),
 * so tests and `?fake-vault` use an in-memory vault instead of a real folder.
 */
export interface VaultSource {
  readonly start: () => Promise<VaultStart>;
  /** Every vault this device knows of, for the vault list. */
  readonly list: () => Promise<VaultList>;
  /** Asks for a folder and opens it as the vault. Needs a user gesture. */
  readonly open: () => AsyncResult<OpenOutcome, OpenFailed>;
  /**
   * Opens the folder `id` of the list, asking the browser to allow it again
   * where it must. Needs a user gesture.
   */
  readonly openFolder: (id: string) => Promise<ResumeOutcome>;
  /**
   * Takes the folder `id` off the list (從清單移除): nothing in it changes,
   * and it is listed again once it is picked again. Gives what puts it back in
   * its place; undefined when it could not be taken off.
   */
  readonly removeFolder: (id: string) => Promise<(() => Promise<void>) | undefined>;
  /** Connecting to a Kushi server, where this app offers it. */
  readonly server?: ServerSignIn;
}
