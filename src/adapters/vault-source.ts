import type { Vault } from "../core/vault/index.ts";
import type { AsyncResult } from "../lib/result/index.ts";

/**
 * Where the app stands when it starts. The app shows only these; how a
 * source finds out (feature checks, a remembered folder) stays inside it.
 */
export type VaultStart =
  /** This browser cannot open a folder on the computer. */
  | { readonly _tag: "Unsupported" }
  /** No vault yet: the app asks for a folder. */
  | { readonly _tag: "NoVault" }
  /** A vault ready to read. */
  | { readonly _tag: "Ready"; readonly vault: Vault };

/** What came of asking for a folder. Cancelling the picker is not an error. */
export type OpenOutcome =
  | { readonly _tag: "Opened"; readonly vault: Vault }
  | { readonly _tag: "Cancelled" };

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
  /** Asks for a folder and opens it as the vault. Needs a user gesture. */
  readonly open: () => AsyncResult<OpenOutcome, OpenFailed>;
}
