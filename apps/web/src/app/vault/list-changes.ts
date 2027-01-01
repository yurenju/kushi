// What the person does to the vault list itself: deleting a vault and
// restoring it, and taking a folder off the list; each tells of it in a
// notice over the list, with the way back.
import { type Notices, closing } from "../notice/notices.ts";
import type { LocalFolder, VaultSource } from "../../adapters/vault-source.ts";
import type { VaultSummary } from "@kushi/core/sync/http-server-vault.ts";
import { deletedVaultsMessages } from "./deleted-vaults.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** What can be done to the vault list `source` gives; `show` shows the list as it stands then. */
export const listChanges = (source: VaultSource, notices: Notices, show: () => Promise<void>) => {
  const { server } = source;
  const told = (key: string, text: string, undo: () => void) =>
    notices.show({
      key,
      tone: "info",
      text,
      actions: [
        {
          label: t(deletedVaultsMessages.undo),
          run: () => {
            notices.dismiss(key);
            undo();
          },
        },
        closing(notices, key),
      ],
    });

  /** Restores a deleted vault. */
  const restore = async (vault: VaultSummary): Promise<void> => {
    if (server === undefined) return;
    const key = `vault ${vault.id}`;
    const restored = await server.restore(vault);
    notices.show(
      restored._tag === "Ok"
        ? {
            key,
            tone: "info",
            text: t(deletedVaultsMessages.restored, { vault: restored.value.name }),
            actions: [closing(notices, key)],
          }
        : {
            key,
            tone: "danger",
            text: t(deletedVaultsMessages.notRestored, { vault: vault.name }),
            actions: [closing(notices, key)],
          },
    );
    await show();
  };

  return {
    restore,
    /** Deletes a vault from the server; false when that failed. */
    remove: async (vault: VaultSummary): Promise<boolean> => {
      const removed = await server?.remove(vault);
      if (removed?._tag !== "Ok") return false;
      await show();
      told(
        `vault ${vault.id}`,
        t(deletedVaultsMessages.deleted, { vault: vault.name }),
        () => void restore(vault),
      );
      return true;
    },
    /** Takes a folder on this computer off the list. */
    removeFolder: async (folder: LocalFolder): Promise<void> => {
      const putBack = await source.removeFolder(folder.id);
      await show();
      if (putBack === undefined) return;
      told(
        `folder ${folder.id}`,
        t(deletedVaultsMessages.removed, { folder: folder.name }),
        () => void putBack().then(show),
      );
    },
  };
};
