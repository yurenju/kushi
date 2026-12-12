/**
 * Which folders of a vault are open in the file tree, kept in localStorage
 * per vault so the tree looks the same the next time the vault is opened.
 * Without storage the tree still opens and closes; it is only not remembered.
 */
import { match, tryCatch } from "../../lib/result/index.ts";
import { readSetting, writeSetting } from "../storage/local-settings.ts";

const storageKey = (vaultName: string) => `kushi-expanded-folders:${vaultName}`;

/** What was stored was not written by this module, or by an older version of it. */
class NotStoredFolders {
  readonly _tag = "NotStoredFolders";
  constructor(readonly cause: unknown) {}
}

const isPathList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/** The folders stored as open for the vault, or none (the first time: all closed). */
export const loadExpandedFolders = (vaultName: string): ReadonlySet<string> => {
  const stored = readSetting(storageKey(vaultName));
  if (stored === undefined) return new Set();
  return match(
    tryCatch(
      (): unknown => JSON.parse(stored),
      (cause) => new NotStoredFolders(cause),
    ),
    {
      Ok: ({ value }) => new Set(isPathList(value) ? value : []),
      Err: () => new Set<string>(),
    },
  );
};

export const storeExpandedFolders = (vaultName: string, folders: ReadonlySet<string>): void =>
  writeSetting(storageKey(vaultName), JSON.stringify([...folders]));
