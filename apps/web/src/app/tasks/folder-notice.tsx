import type { ReactNode } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import type { FolderState } from "./linked-folders.ts";
import { UNLINK_FOLDER } from "./use-link-folder.tsx";
import "../styles/tasks.css";

const textOf = (state: FolderState): string => {
  switch (state._tag) {
    case "Opens":
      return "說明在主筆記裡。";
    case "Taken":
      return `「${state.folder}」已經是「${state.first.title}」的目錄，一個目錄只能連結一個任務。`;
    case "NotKnown":
      return `連結的目錄是「${state.folder}」，筆記庫還沒列完，現在打不開主筆記。`;
    case "NoFolder":
      return `找不到「${state.folder}」`;
    case "NoMainNote":
      return `「${state.folder}」裡找不到 README.md`;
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
  readonly onOpen: (mainNote: NotePath) => void;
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
          <button type="button" className="button" onClick={() => props.onOpen(state.mainNote)}>
            打開主筆記
          </button>
        )}
        {state._tag === "NoMainNote" && onLink !== undefined && (
          <button type="button" className="button" onClick={() => onLink(state.folder)}>
            建立或挑一篇…
          </button>
        )}
        {state._tag !== "Opens" && state._tag !== "NotKnown" && onLink !== undefined && (
          <button type="button" className="button" onClick={() => onLink()}>
            重新選擇…
          </button>
        )}
        {onLink !== undefined && (
          <button type="button" className="button" onClick={props.onUnlink}>
            {UNLINK_FOLDER}
          </button>
        )}
      </div>
    </div>
  );
};
