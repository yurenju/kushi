import { type ReactNode, useId } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { isCommandShiftOnly } from "../../editor/view/index.ts";
import type { FolderState } from "./linked-folders.ts";
import "../styles/tasks.css";
import { mainNoteName, taskName } from "@kushi/core/core/tasks/index.ts";
import { offReason } from "../settings/off-reason.ts";
import { useReadSettings, useSettingsShown, useVaultSettings } from "../settings/vault-settings.ts";
import { commonMessages } from "../common.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

const textOf = (state: FolderState): string => {
  switch (state._tag) {
    case "Opens":
      return t(taskFoldersMessages.inMainNote);
    case "Taken":
      return t(taskFoldersMessages.takenBy, { folder: state.folder, title: taskName(state.first) });
    case "NotKnown":
      return t(taskFoldersMessages.notListedYet, { folder: state.folder });
    case "NoFolder":
      return t(taskFoldersMessages.folderNotFound, { folder: state.folder });
    case "NoMainNote":
      return t(taskFoldersMessages.noMainNote, { folder: state.folder, file: mainNoteName });
    default:
      return unreachable(state);
  }
};

/**
 * In the place of a linked task's description (說明), while its main note
 * does not simply open: what is the matter with its folder (連結目錄), and
 * what can be done about it.
 */
export const FolderNotice = (props: {
  readonly state: FolderState;
  /** Goes to the main note, or opens it `beside`. */
  readonly onOpen: (mainNote: NotePath, beside: boolean) => void;
  /** Has another folder chosen, or a main note made in `folder`, its own. Absent while tasks cannot be changed. */
  readonly onLink: ((folder?: NotePath) => void) | undefined;
  readonly onUnlink: () => void;
}): ReactNode => {
  const { state, onLink } = props;
  const canMake = state._tag === "NoMainNote" && onLink !== undefined;
  const settings = useVaultSettings();
  // They say what a new main note starts from.
  useReadSettings(canMake);
  const { off } = useSettingsShown();
  const notMade = canMake && off !== undefined ? offReason(off) : undefined;
  const notMadeId = useId();
  return (
    <div className="folder-notice">
      <p>{textOf(state)}</p>
      {notMade !== undefined && <p id={notMadeId}>{notMade}</p>}
      <div className="folder-notice-actions">
        {state._tag === "Opens" && (
          <button
            type="button"
            className="button"
            onClick={(event) => props.onOpen(state.mainNote, isCommandShiftOnly(event))}
          >
            {t(taskFoldersMessages.openMainNote)}
          </button>
        )}
        {canMake && (
          <button
            type="button"
            className="button"
            disabled={off !== undefined}
            aria-describedby={notMade === undefined ? undefined : notMadeId}
            onClick={() => onLink(state.folder)}
          >
            {t(taskFoldersMessages.makeMainNote, { file: mainNoteName })}
          </button>
        )}
        {notMade !== undefined && off?._tag !== "NewerSettingsFile" && (
          <button type="button" className="button" onClick={() => void settings.read()}>
            {t(commonMessages.tryAgain)}
          </button>
        )}
        {state._tag !== "Opens" && state._tag !== "NotKnown" && onLink !== undefined && (
          <button type="button" className="button" onClick={() => onLink()}>
            {t(taskFoldersMessages.chooseAgain)}
          </button>
        )}
        {onLink !== undefined && (
          <button type="button" className="button" onClick={props.onUnlink}>
            {t(taskFoldersMessages.unlink)}
          </button>
        )}
      </div>
    </div>
  );
};
