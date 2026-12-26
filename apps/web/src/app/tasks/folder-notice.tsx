import type { ReactNode } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { isCommandShiftOnly } from "../../editor/view/index.ts";
import type { FolderState } from "./linked-folders.ts";
import "../styles/tasks.css";
import { mainNoteName, taskName } from "@kushi/core/core/tasks/index.ts";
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
  /** Absent while tasks cannot be changed. */
  readonly onLink: ((folder?: NotePath) => void) | undefined;
  readonly onUnlink: () => void;
}): ReactNode => {
  const { state, onLink } = props;
  return (
    <div className="folder-notice">
      <p>{textOf(state)}</p>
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
        {state._tag === "NoMainNote" && onLink !== undefined && (
          <button type="button" className="button" onClick={() => onLink(state.folder)}>
            {t(taskFoldersMessages.makeOrChoose)}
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
