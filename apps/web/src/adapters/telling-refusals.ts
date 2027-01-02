// A vault on a Kushi server that tells when the server takes none of this
// device's requests: its sign-in is no longer accepted, or the versions are
// too far apart; or nothing for the vault, which is gone or out of reach. Every request to the vault goes through it, so that is known
// whichever finds out first (`ServerStanding`).
import type { Result } from "@kushi/core/lib/result/index.ts";
import type {
  Forbidden,
  IncompatibleApiVersion,
  ServerVault,
  Unauthenticated,
} from "@kushi/core/sync/index.ts";

/** What the server says to a device it takes nothing from, or nothing for this vault. */
export type Refusal = Unauthenticated | IncompatibleApiVersion | Forbidden;

const isRefusal = (error: { readonly _tag: string }): error is Refusal =>
  error._tag === "Unauthenticated" ||
  error._tag === "IncompatibleApiVersion" ||
  error._tag === "Forbidden";

/**
 * `vault`, calling `refused` with each such refusal, and `taken` with each
 * request the server did, before whoever asked has the answer.
 */
export const tellingRefusals = (
  vault: ServerVault,
  { refused, taken }: { readonly refused: (refusal: Refusal) => void; readonly taken: () => void },
): ServerVault => {
  const telling =
    <A extends unknown[], T, E extends { readonly _tag: string }>(
      call: (...args: A) => Promise<Result<T, E>>,
    ): ((...args: A) => Promise<Result<T, E>>) =>
    async (...args) => {
      const result = await call(...args);
      if (result._tag === "Ok") taken();
      else if (isRefusal(result.error)) refused(result.error);
      return result;
    };
  return {
    apiVersion: telling(vault.apiVersion),
    list: telling(vault.list),
    changesSince: telling(vault.changesSince),
    subscribe: telling(vault.subscribe),
    read: telling(vault.read),
    thumbnail: telling(vault.thumbnail),
    readMany: telling(vault.readMany),
    mayLinkTo: telling(vault.mayLinkTo),
    write: telling(vault.write),
    create: telling(vault.create),
    createFolder: telling(vault.createFolder),
    deleteFile: telling(vault.deleteFile),
    move: telling(vault.move),
    deleteFolder: telling(vault.deleteFolder),
    search: telling(vault.search),
    history: telling(vault.history),
    readVersion: telling(vault.readVersion),
    restoreVersion: telling(vault.restoreVersion),
    trash: telling(vault.trash),
    readTrashed: telling(vault.readTrashed),
    restoreTrashed: telling(vault.restoreTrashed),
    activity: telling(vault.activity),
    report: telling(vault.report),
  };
};
