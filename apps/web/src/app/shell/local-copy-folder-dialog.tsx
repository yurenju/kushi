import { useId } from "react";
import type { FolderToUpload } from "../../adapters/remote-vault.ts";
import { DialogWarning, useModalDialog } from "./dialog.tsx";
import { namesInRow } from "../joining.ts";
import { commonMessages } from "../common.messages.ts";
import { localCopyMessages } from "./local-copy.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** A folder picked for 同步到電腦上的目錄 that is not empty: what the dialog asks or says. */
export type NonEmptyFolder =
  /** The folder holds files, the vault none: upload them and sync? */
  | { readonly _tag: "UploadExisting"; readonly survey: FolderToUpload }
  /** Both hold files (or the folder is bound to another vault): refused. */
  | { readonly _tag: "NotEmpty"; readonly folder: string };

type LocalCopyFolderDialogProps = {
  readonly picked: NonEmptyFolder;
  /** The vault's name, as the title says it. */
  readonly vaultName: string;
  /** 上傳並同步. */
  readonly onUpload: () => void;
  /** 選其他目錄…: asks for a folder again. */
  readonly onPickOther: () => void;
  /** Closed without either: 取消, Esc or a click outside. */
  readonly onClose: () => void;
};

/** What the upload does: the vault is empty, the folder's files go up, and both stay in sync. */
const uploadText = (survey: FolderToUpload, vaultName: string): string =>
  t(localCopyMessages.uploadText, {
    vault: vaultName,
    notes: survey.notes,
    others: survey.others,
  });

/** What is not uploaded, and where the rules are, under the confirmation. */
const leftOutText = (survey: FolderToUpload): string => {
  const { hasRules, leftOut: count } = survey;
  if (count === 0) return t(hasRules ? localCopyMessages.rulesThere : localCopyMessages.rulesMade);
  const names = namesInRow(survey.leftOutNames);
  if (count > survey.leftOutNames.length) {
    const many = hasRules
      ? localCopyMessages.manyLeftOutRulesThere
      : localCopyMessages.manyLeftOutRulesMade;
    return t(many, { names, count });
  }
  return t(hasRules ? localCopyMessages.leftOutRulesThere : localCopyMessages.leftOutRulesMade, {
    names,
  });
};

/**
 * After a folder is picked for 同步到電腦上的目錄 that is not empty (Dialog in
 * docs/design-system.md): into an empty vault, the confirmation that its
 * files are uploaded and synced from now on, and what is left out; when
 * both hold files, why it cannot be, and 選其他目錄…. It opens as it
 * mounts; unmount it once it closes.
 */
export const LocalCopyFolderDialog = (props: LocalCopyFolderDialogProps) => {
  const { picked, vaultName } = props;
  const { dialog, end } = useModalDialog();
  const ids = useId();

  return (
    <dialog
      ref={dialog}
      className="dialog local-copy-folder-dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={() => end(props.onClose)}
    >
      {picked._tag === "UploadExisting" ? (
        <>
          <h1 id={`${ids}-title`} className="dialog-title">
            {t(localCopyMessages.uploadTitle, { folder: picked.survey.folder, vault: vaultName })}
          </h1>
          <p className="dialog-text">{uploadText(picked.survey, vaultName)}</p>
          <p className="dialog-text">{leftOutText(picked.survey)}</p>
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => end(props.onClose)}>
              {t(commonMessages.cancel)}
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => end(props.onUpload)}
            >
              {t(localCopyMessages.upload)}
            </button>
          </div>
        </>
      ) : (
        <>
          <h1 id={`${ids}-title`} className="dialog-title">
            {t(localCopyMessages.refusedTitle, { folder: picked.folder, vault: vaultName })}
          </h1>
          <DialogWarning>
            {t(localCopyMessages.refusedText, { folder: picked.folder, vault: vaultName })}
          </DialogWarning>
          <div className="dialog-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={() => end(props.onPickOther)}
            >
              {t(localCopyMessages.pickOther)}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
};
