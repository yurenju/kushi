import { useId } from "react";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { useModalDialog } from "../shell/dialog.tsx";
import { historyMessages } from "./history.messages.ts";

/**
 * 還原成〈時間〉的內容？: the confirmation (Dialog in docs/design-system.md)
 * before a note is made as it was. It opens as it mounts; unmount it once
 * it closes.
 */
export const RestoreDialog = (props: {
  /** When the version was saved: 「1 月 1 日 15:13」. */
  readonly moment: string;
  readonly onRestore: () => void;
  /** Closed, restoring or not: 取消, Esc, a click outside, or after onRestore. */
  readonly onClose: () => void;
}) => {
  const { dialog } = useModalDialog();
  const ids = useId();
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      closedby="any"
      onClose={props.onClose}
    >
      <form method="dialog" onSubmit={props.onRestore}>
        <h1 id={`${ids}-title`} className="dialog-title">
          {t(historyMessages.restoreTitle, { moment: props.moment })}
        </h1>
        <p id={`${ids}-text`} className="dialog-text">
          {t(historyMessages.restoreText)}
        </p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            {t(commonMessages.cancel)}
          </button>
          <button type="submit" className="button button-primary">
            {t(historyMessages.restoreNow)}
          </button>
        </div>
      </form>
    </dialog>
  );
};
