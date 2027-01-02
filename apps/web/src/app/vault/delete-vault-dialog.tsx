import { useEffect, useEffectEvent, useId, useState } from "react";
import type { ServerRequestFailed } from "../../adapters/vault-source.ts";
import type { AsyncResult } from "@kushi/core/lib/result/index.ts";
import type { VaultContents } from "@kushi/core/sync/server-vaults.ts";
import { commonMessages } from "../common.messages.ts";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import { useOnline } from "../shell/use-online.ts";
import { deletedVaultsMessages } from "./deleted-vaults.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** `name` as it is compared: however the keyboard composes its letters, without the spaces around it. */
const compared = (name: string): string => name.normalize("NFC").trim();

/** What is in the vault and goes with it, each kind there is any of. */
const whatGoes = ({ notes, otherFiles, tasks = 0 }: VaultContents): string => {
  const contents = [
    ...(notes > 0 ? [t(deletedVaultsMessages.countNotes, { count: notes })] : []),
    ...(otherFiles > 0 ? [t(deletedVaultsMessages.countOtherFiles, { count: otherFiles })] : []),
    ...(tasks > 0 ? [t(deletedVaultsMessages.countTasks, { count: tasks })] : []),
  ];
  return contents.length === 0
    ? t(deletedVaultsMessages.emptyGoes)
    : t(deletedVaultsMessages.whatGoes, { contents: t.list(contents) });
};

/**
 * 刪除筆記庫「〈名稱〉」？: the confirmation (Dialog in docs/design-system.md)
 * before a vault is deleted from the server. It says what goes, which it
 * asks the server as it mounts, and has the vault's name typed first. It
 * stays open while the vault is deleted, and when that failed. Unmount it
 * once it closes.
 */
export const DeleteVaultDialog = (props: {
  readonly vaultName: string;
  /** The folder on this computer the vault syncs to, by name. */
  readonly folder?: string | undefined;
  /** What the vault has in it, as the server says. */
  readonly look: () => AsyncResult<VaultContents, ServerRequestFailed>;
  /** Deletes it; false when that failed. */
  readonly onDelete: () => Promise<boolean>;
  readonly onClose: () => void;
}) => {
  const { dialog } = useModalDialog();
  const ids = useId();
  const online = useOnline();
  const [contents, setContents] = useState<VaultContents | "failed" | undefined>(undefined);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState<"now" | "failed" | undefined>(undefined);

  const look = useEffectEvent(props.look);
  // Again once the device is back online.
  useEffect(() => {
    if (!online) return undefined;
    let live = true;
    void look().then((looked) => {
      if (live) setContents(looked._tag === "Ok" ? looked.value : "failed");
    });
    return () => {
      live = false;
    };
  }, [online]);

  const known = contents === "failed" ? undefined : contents;
  const problem = !online
    ? deletedVaultsMessages.deleteOffline
    : contents === "failed"
      ? deletedVaultsMessages.cannotReach
      : deleting === "failed"
        ? deletedVaultsMessages.notDeleted
        : undefined;
  const mayDelete =
    online &&
    known !== undefined &&
    deleting !== "now" &&
    compared(typed) === compared(props.vaultName);

  const confirm = async () => {
    if (!mayDelete) return;
    setDeleting("now");
    if (await props.onDelete()) dialog.current?.close();
    else setDeleting("failed");
  };

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={props.onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void confirm();
        }}
      >
        <h1 id={`${ids}-title`} className="dialog-title">
          {t(deletedVaultsMessages.title, { vault: props.vaultName })}
        </h1>
        <div role="status">
          {known !== undefined && known.published > 0 && (
            <DialogWarning>
              {t(deletedVaultsMessages.published, { count: known.published })}
            </DialogWarning>
          )}
          {known !== undefined ? (
            <p className="dialog-text">{whatGoes(known)}</p>
          ) : (
            problem === undefined && (
              <p className="dialog-text">{t(deletedVaultsMessages.looking)}</p>
            )
          )}
        </div>
        {props.folder !== undefined && (
          <p className="dialog-text">
            {t(deletedVaultsMessages.folderStays, { folder: props.folder })}
          </p>
        )}
        <div className="delete-vault-name">
          <label htmlFor={`${ids}-name`}>
            {t(deletedVaultsMessages.typeName, { vault: props.vaultName })}
          </label>
          <input
            id={`${ids}-name`}
            className="text-field"
            value={typed}
            onChange={({ currentTarget }) => setTyped(currentTarget.value)}
            autoComplete="off"
            data-1p-ignore
            autoCapitalize="none"
            spellCheck={false}
          />
        </div>
        <div role="status">
          {problem !== undefined && <p className="dialog-text">{t(problem)}</p>}
        </div>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            {t(commonMessages.cancel)}
          </button>
          <button type="submit" className="button button-danger" disabled={!mayDelete}>
            {t(deletedVaultsMessages.confirm)}
          </button>
        </div>
      </form>
    </dialog>
  );
};
