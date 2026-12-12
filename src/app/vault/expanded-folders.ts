/**
 * Which folders of a vault are open in the file tree, kept in localStorage
 * per vault so the tree looks the same the next time the vault is opened.
 * Without storage the tree still opens and closes; it is only not remembered.
 */
import { match, tryCatch } from "../../lib/result/index.ts";

const storageKey = (vaultName: string) => `kushi-expanded-folders:${vaultName}`;

/** localStorage threw: site data is blocked, or the quota is full. */
class StorageUnavailable {
  readonly _tag = "StorageUnavailable";
  constructor(readonly cause: unknown) {}
}

/** What was stored was not written by this module, or by an older version of it. */
class NotStoredFolders {
  readonly _tag = "NotStoredFolders";
  constructor(readonly cause: unknown) {}
}

const isPathList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** The folders stored as open for the vault, or none (the first time: all closed). */
export const loadExpandedFolders = (vaultName: string): ReadonlySet<string> =>
  match(
    tryCatch(
      () => localStorage.getItem(storageKey(vaultName)),
      (cause) => new StorageUnavailable(cause),
    ),
    {
      Ok: ({ value }) =>
        value === null
          ? new Set<string>()
          : match(
              tryCatch(
                (): unknown => JSON.parse(value),
                (cause) => new NotStoredFolders(cause),
              ),
              {
                Ok: (parsed) => new Set(isPathList(parsed.value) ? parsed.value : []),
                Err: () => new Set<string>(),
              },
            ),
      Err: () => new Set<string>(),
    },
  );

export const storeExpandedFolders = (vaultName: string, folders: ReadonlySet<string>): void => {
  tryCatch(
    () => localStorage.setItem(storageKey(vaultName), JSON.stringify([...folders])),
    (cause) => new StorageUnavailable(cause),
  );
};
