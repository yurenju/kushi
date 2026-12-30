import { useId } from "react";
import type { Removal } from "@kushi/core/core/publishing/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { DialogWarning, useModalDialog } from "../shell/dialog.tsx";
import { publishingMessages } from "./publishing.messages.ts";

/** What there is to say of the folder that would go: what becomes of it, and every file that is not known to be Kushi's. */
const Going = ({ removal, repo }: { readonly removal: Removal; readonly repo: string }) => {
  const { folder, count, others, known } = removal;
  if (count === 0) {
    return (
      <p className="dialog-text">{t(publishingMessages.unpublishNothing, { repo, folder })}</p>
    );
  }
  return (
    <>
      <p className="dialog-text">{t(publishingMessages.unpublishText, { folder })}</p>
      <p className="dialog-text">{t(publishingMessages.unpublishHistory)}</p>
      {others.length > 0 && (
        <DialogWarning>
          <p className="unpublish-others">
            {t(publishingMessages[known ? "unpublishOthers" : "unpublishUnknown"], {
              count: others.length,
            })}
          </p>
          <ul className="overwrite-files">
            {others.map((path) => (
              <li key={path}>{path.slice(folder.length + 1)}</li>
            ))}
          </ul>
        </DialogWarning>
      )}
    </>
  );
};

/**
 * Asks whether to take the article of `note` down (取消發布), with what goes
 * from `repo` once that is known (`removal`): until then there is nothing to agree to. Open for
 * as long as it is rendered; the focus is on 取消.
 */
export const UnpublishDialog = (props: {
  /** What the note is called. */
  readonly note: string;
  /** The article's address; undefined where the note has none that can be opened. */
  readonly url: string | undefined;
  readonly repo: string;
  readonly removal: Removal | undefined;
  /** It was agreed to, and the folder has changed since. */
  readonly again: boolean;
  readonly onUnpublish: (removal: Removal) => void;
  /** It closed, whatever was chosen. */
  readonly onEnd: () => void;
}) => {
  const { note, url, repo, removal, again, onUnpublish, onEnd } = props;
  const { dialog, end } = useModalDialog();
  const ids = useId();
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
        {url === undefined
          ? t(publishingMessages.unpublishTitleNoSite, { note })
          : t(publishingMessages.unpublishTitle, { note, site: new URL(url).host })}
      </h1>
      <div id={`${ids}-text`} role="status">
        {again && <p className="dialog-text">{t(publishingMessages.unpublishChanged)}</p>}
        {removal === undefined ? (
          <p className="dialog-text">{t(publishingMessages.unpublishLooking)}</p>
        ) : (
          <Going removal={removal} repo={repo} />
        )}
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(onEnd)}>
          {t(commonMessages.cancel)}
        </button>
        <button
          type="button"
          className="button button-danger"
          disabled={removal === undefined}
          onClick={() =>
            removal !== undefined &&
            end(() => {
              onEnd();
              onUnpublish(removal);
            })
          }
        >
          {t(publishingMessages.unpublishNow)}
        </button>
      </div>
    </dialog>
  );
};
