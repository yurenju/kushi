import { useId, useState } from "react";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import type { OfflineAccess } from "../../adapters/remote-vault.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { useModalDialog } from "./dialog.tsx";
import { offlineAccessMessages } from "./offline-access.messages.ts";

/** One choice of 離線存取: what it keeps, in the person's words, and the button that applies it. */
type Choice = {
  readonly access: OfflineAccess;
  readonly label: Message;
  readonly description: Message;
  /** A line under the description, on where it works. */
  readonly note?: Message;
  /** The button that applies it, in place of 套用 (選擇目錄… for a folder on this computer). */
  readonly action: Message;
};

/**
 * The choices, in order. One a browser cannot offer (同步到電腦上的目錄
 * without `showDirectoryPicker`) is left out of this list where it is made.
 */
const CHOICES: readonly Choice[] = [
  {
    access: "opened",
    label: offlineAccessMessages.opened,
    description: offlineAccessMessages.openedAbout,
    action: offlineAccessMessages.apply,
  },
  {
    access: "browser",
    label: offlineAccessMessages.browser,
    description: offlineAccessMessages.browserAbout,
    action: offlineAccessMessages.apply,
  },
];

/** 同步到電腦上的目錄, offered only where the browser can pick a folder. */
const SYNC_TO_FOLDER: Choice = {
  access: "folder",
  label: offlineAccessMessages.folder,
  description: offlineAccessMessages.folderAbout,
  note: offlineAccessMessages.folderNote,
  action: offlineAccessMessages.chooseFolder,
};

/** The name of `access`, as the dialog lists it. */
export const offlineAccessLabel = (access: OfflineAccess): string => {
  const label = [...CHOICES, SYNC_TO_FOLDER].find((each) => each.access === access)?.label;
  return label === undefined ? access : t(label);
};

type OfflineAccessDialogProps = {
  /** The vault's name, as the title says it. */
  readonly vaultName: string;
  /** How much this device keeps now, chosen when the dialog opens. */
  readonly current: OfflineAccess;
  /**
   * Whether this browser can sync to a folder on the computer, offering the
   * third choice; it is offered anyway while it is the current one.
   */
  readonly canSyncToFolder?: boolean;
  /** The person chose `access` and applied it. */
  readonly onApply: (access: OfflineAccess) => void;
  /** Closed, applied or not: 取消, Esc, a click outside, or after onApply. */
  readonly onClose: () => void;
};

/**
 * 離線存取…: a modal dialog (Dialog in docs/design-system.md) asking how much
 * of the open vault this device keeps, one radio choice each with what it
 * means. The button applies the choice; 取消, Esc or a click outside leave it
 * as it was. It opens as it mounts; unmount it once it closes.
 */
export const OfflineAccessDialog = (props: OfflineAccessDialogProps) => {
  const { current } = props;
  const { dialog } = useModalDialog();
  const ids = useId();
  const [chosen, setChosen] = useState<OfflineAccess>(current);

  const choices =
    props.canSyncToFolder === true || current === "folder" ? [...CHOICES, SYNC_TO_FOLDER] : CHOICES;
  // The current choice takes nothing more: its button only closes, as 套用.
  const action =
    choices.find((each) => each.access === chosen && chosen !== current)?.action ??
    offlineAccessMessages.apply;

  return (
    <dialog
      ref={dialog}
      className="dialog options-dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={props.onClose}
    >
      <form
        method="dialog"
        onSubmit={() => {
          if (chosen !== current) props.onApply(chosen);
        }}
      >
        <h1 id={`${ids}-title`} className="dialog-title">
          {t(offlineAccessMessages.question, { vault: props.vaultName })}
        </h1>
        <fieldset className="dialog-options">
          {choices.map((each) => (
            <label key={each.access} className="dialog-option">
              <input
                type="radio"
                name={`${ids}-access`}
                value={each.access}
                checked={each.access === chosen}
                aria-describedby={`${ids}-${each.access}`}
                onChange={() => setChosen(each.access)}
              />
              <span className="dialog-option-text">
                <span className="dialog-option-label">{t(each.label)}</span>
                <span id={`${ids}-${each.access}`} className="dialog-option-description">
                  {t(each.description)}
                </span>
                {each.note !== undefined && (
                  <span className="dialog-option-note">{t(each.note)}</span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>
            {t(commonMessages.cancel)}
          </button>
          <button type="submit" className="button">
            {t(action)}
          </button>
        </div>
      </form>
    </dialog>
  );
};
