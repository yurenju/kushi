import { useId } from "react";
import { DialogWarning, useModalDialog } from "./dialog.tsx";
import { commonMessages } from "../common.messages.ts";
import { localCopyMessages } from "./local-copy.messages.ts";
import { t } from "../../lib/i18n/index.ts";

type StopSyncDialogProps = {
  /** The folder on this computer the vault syncs to, by name. */
  readonly folder: string;
  /** The vault on the server, by name. */
  readonly vaultName: string;
  /** What this device keeps once it stops, as 離線存取 names it. */
  readonly next: string;
  /** How many notes have changes not sent yet while offline; 0 when online or none wait. */
  readonly unsent: number;
  /** The person chose to stop. */
  readonly onStop: () => void;
  /** Closed, stopped or not: 取消, Esc, a click outside, or after onStop. */
  readonly onClose: () => void;
};

/**
 * 停止同步電腦上的「〈目錄〉」目錄？: the confirmation (Dialog in
 * docs/design-system.md) before a vault stops syncing to a folder on this
 * computer, as 離線存取 changes from it to another choice. Offline with
 * changes not sent, a warning says they stay only in the folder. It opens as
 * it mounts; unmount it once it closes.
 */
export const StopSyncDialog = (props: StopSyncDialogProps) => {
  const { dialog } = useModalDialog();
  const ids = useId();

  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={props.onClose}
    >
      <form method="dialog" onSubmit={props.onStop}>
        <h1 id={`${ids}-title`} className="dialog-title">
          {t(localCopyMessages.stopTitle, { folder: props.folder })}
        </h1>
        {props.unsent > 0 && (
          <DialogWarning>{t(localCopyMessages.stopUnsent, { count: props.unsent })}</DialogWarning>
        )}
        <p className="dialog-text">
          {t(localCopyMessages.stopText, { vault: props.vaultName, access: props.next })}
        </p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            {t(commonMessages.cancel)}
          </button>
          <button type="submit" className="button button-primary">
            {t(props.unsent > 0 ? localCopyMessages.stopAnyway : localCopyMessages.stop)}
          </button>
        </div>
      </form>
    </dialog>
  );
};
