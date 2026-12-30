import { useId } from "react";
import type { ChangedElsewhere } from "@kushi/core/core/publishing/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { useModalDialog } from "../shell/dialog.tsx";
import { publishingMessages } from "./publishing.messages.ts";

/**
 * Asks whether to write over the article of `note` that is not in `repo` as Kushi left
 * it, or of which that is not known, naming the files. Open for as long as it
 * is rendered; the focus is on 取消, and nothing is sent until it is agreed to.
 */
export const OverwriteDialog = (props: {
  /** What the note is called. */
  readonly note: string;
  readonly repo: string;
  readonly changed: ChangedElsewhere;
  readonly onOverwrite: () => void;
  /** It closed, whatever was chosen. */
  readonly onEnd: () => void;
}) => {
  const { note, repo, changed, onOverwrite, onEnd } = props;
  const { dialog, end } = useModalDialog();
  const ids = useId();
  const says = changed.gone ? "goneText" : changed.known ? "changedText" : "unknownText";
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      closedby="any"
      onClose={() => end(onEnd)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {t(publishingMessages[changed.gone ? "goneTitle" : "replaceTitle"], { note })}
      </h1>
      <div id={`${ids}-text`}>
        <p className="dialog-text">{t(publishingMessages[says], { repo })}</p>
        <ul className="overwrite-files">
          {changed.paths.map((path) => (
            <li key={path}>{path}</li>
          ))}
        </ul>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(onEnd)}>
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className="button button-danger"
          onClick={() =>
            end(() => {
              onEnd();
              onOverwrite();
            })
          }
        >
          {t(publishingMessages[changed.gone ? "putBack" : "replace"])}
        </button>
      </div>
    </dialog>
  );
};
