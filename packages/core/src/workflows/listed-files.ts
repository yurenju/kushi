import type { VaultFiles } from "../core/links/index.ts";
import type { FileVersion, NotePath, VaultEntry, VaultFile } from "../core/vault/index.ts";

/** What files the vault holds, as it was last listed. */
export type ListedFiles = {
  /** Every file, for the links and what a canvas names; undefined until there is a listing, or what it was last known to hold. */
  readonly files: () => VaultFiles | undefined;
  /**
   * Whether all this is only as the vault was last known, its first listing
   * not done yet: what is missing may be there all the same, so nothing
   * remembered is to be forgotten for it, nor said to be gone.
   */
  readonly provisional: () => boolean;
  /**
   * Calls `listener` each time a listing is done, and when what the vault was
   * last known to hold is there before the first is. Returns a function that unsubscribes.
   */
  readonly subscribe: (listener: () => void) => () => void;
};

/** The vault as it was last listed, for who changes its files too, or asks for another listing. */
export type ListedVault = ListedFiles & {
  /** The tree as the file tree shows it; undefined until there is a listing, or what it was last known to hold. */
  readonly tree: () => readonly VaultEntry[] | undefined;
  /** Every file with when it was last modified and its version, for the note list; undefined as `tree` is. */
  readonly noteListFiles: () => readonly VaultFile[] | undefined;
  /** Every folder, those with no notes included, for the note list; undefined as `tree` is. */
  readonly folders: () => readonly NotePath[] | undefined;
  /**
   * Resolves once the first listing ended, failed or not: what is about to
   * act on every file there waits for it while `provisional`.
   */
  readonly firstEnded: Promise<void>;
  /** Whether the vault could not be listed, and never was yet: there is at most what it was last known to hold. */
  readonly failed: () => boolean;
  /**
   * Kushi wrote the note at `path` at `at`, in milliseconds since the epoch, as `version`: those are its
   * modification time and version until a listing started later gives the
   * vault's own. Autosave writes every second or so while typing, so the
   * vault is not listed again for it.
   */
  readonly written: (path: NotePath, at: number, version: FileVersion) => void;
  /**
   * Kushi made `file`: it is listed at once, with the folders it is in, and a
   * listing started before does not take it off.
   */
  readonly added: (file: VaultFile) => void;
  /**
   * Lists the vault again: when it opens, when the person comes back, and
   * when Kushi itself added or put back a file. A listing that fails keeps
   * the last one; one that ends after a later listing has is dropped.
   * Never rejects. `own` says it is only for a change Kushi made and the
   * lists show already (`removed`): nothing waits for it to know what others
   * changed (`outsideSeen`).
   */
  readonly list: (why?: "own") => Promise<void>;
};
