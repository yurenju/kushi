import { folderOf, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { showClosableWarning, useNotices } from "../notice/notices.ts";
import { useVault } from "./vault-context.ts";
import { namingMessages } from "./naming.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** The name a new folder's box starts with, all selected. */
export const NEW_FOLDER_NAME = "未命名目錄";

/** How making a folder went: its name was `taken` outside Kushi meanwhile, or a notice says why it was `notMade`. */
export type FolderMade = "made" | "taken" | "notMade";

/**
 * 新增目錄 in the open vault, once the folder is named, for the file tree
 * and the folder page alike. The vault is to be listed again after it,
 * however it went.
 */
export const useNewFolder = (): ((path: NotePath) => Promise<FolderMade>) => {
  const vault = useVault();
  const notices = useNotices();
  /** Says the folder at `path` was not made, and why; it stays until closed. */
  const sayNotMade = (path: NotePath, gone: boolean): FolderMade => {
    const above = folderOf(path);
    const name = nameOf(path);
    const text =
      gone && above !== undefined
        ? t(namingMessages.notMadeFolderGone, { name, above: nameOf(above) })
        : t(namingMessages.notMade, { name });
    showClosableWarning(notices, `not-made:${path}`, text);
    return "notMade";
  };
  return async (path) =>
    match(await vault.createFolder(path), {
      Ok: (): FolderMade => "made",
      Err: ({ error }) =>
        match(error, {
          AlreadyExists: (): FolderMade => "taken",
          FileNotFound: () => sayNotMade(path, true),
          VaultAccessFailed: () => sayNotMade(path, false),
        }),
    });
};
