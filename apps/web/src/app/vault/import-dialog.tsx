import { useEffect, useId, useRef, useState } from "react";
import { type NotePath, parseNotePath, type VaultEntry } from "@kushi/core/core/vault/index.ts";
import {
  type PendingImport,
  previewImport,
  shownFolder,
  sourceOf,
  summaryOf,
} from "./importing.ts";
import { useBackCloses } from "../shell/back-closes.ts";
import { sizeLabel } from "../size-text.ts";
import { commonMessages } from "../common.messages.ts";
import { importingMessages } from "./importing.messages.ts";
import { t } from "../../lib/i18n/index.ts";

/** Every folder of the vault, at every level, in the order the tree shows them. */
const foldersIn = (entries: readonly VaultEntry[]): NotePath[] =>
  entries.flatMap((entry) =>
    entry.kind === "folder" ? [entry.path, ...foldersIn(entry.children)] : [],
  );

const titleText = (pending: PendingImport, vault: string): string => {
  const { name, count } = sourceOf(pending);
  return count === 1
    ? t(importingMessages.title, { name, vault })
    : t(importingMessages.titleSeveral, { name, count, vault });
};

/** The sentence saying an import is a one-time copy (#184: 匯入 is never 同步). */
const oneTimeCopyText = (pending: PendingImport, vault: string): string => {
  const [first] = pending.dropped.source;
  if (pending.dropped.source.length > 1 || first === undefined) {
    return t(importingMessages.onceSeveral, { vault });
  }
  return t(first.kind === "folder" ? importingMessages.onceFolder : importingMessages.onceFile, {
    name: first.name,
    vault,
  });
};

type ImportDialogProps = {
  /** The drop waiting for its confirmation; undefined while the dialog is closed. */
  readonly pending: PendingImport | undefined;
  /** The folder it was dropped on; undefined for the root. */
  readonly target: NotePath | undefined;
  readonly vaultName: string;
  /** The vault as last listed. */
  readonly entries: readonly VaultEntry[];
  /** 匯入, into the folder chosen. */
  readonly onImport: (target: NotePath | undefined) => void;
  /** Closed without importing: 取消, Esc or a click outside. */
  readonly onClose: () => void;
};

/**
 * The confirmation before an import (Dialog in docs/design-system.md): where
 * it goes, which can be changed, how many notes and other files and their
 * size, what is left out and by which rules, and that it is a one-time copy.
 */
export const ImportDialog = (props: ImportDialogProps) => {
  const { pending } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  useBackCloses(() => dialog.current?.close(), pending !== undefined);
  const ids = useId();
  const [target, setTarget] = useState(props.target);
  const [changing, setChanging] = useState(false);
  const [at] = useState(() => new Date());
  // Ending once: importing closes the dialog, which fires `close` too.
  const ended = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (pending === undefined || element === null) return;
    ended.current = false;
    setTarget(props.target);
    setChanging(false);
    element.showModal();
  }, [pending, props.target]);

  const end = (importing: boolean) => {
    if (ended.current) return;
    ended.current = true;
    dialog.current?.close();
    if (importing) props.onImport(target);
    else props.onClose();
  };

  const summary =
    pending === undefined
      ? undefined
      : summaryOf(previewImport(pending, target, props.entries, at));
  const where = (folder: NotePath | undefined) =>
    folder === undefined ? props.vaultName : `${props.vaultName} / ${shownFolder("", folder)}`;

  return (
    <dialog
      ref={dialog}
      className="dialog import-dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={() => end(false)}
    >
      {pending !== undefined && summary !== undefined && (
        <>
          <h1 id={`${ids}-title`} className="dialog-title">
            {titleText(pending, props.vaultName)}
          </h1>
          <dl className="import-dialog-facts">
            <div>
              <dt id={`${ids}-where`}>{t(importingMessages.where)}</dt>
              <dd>
                {changing ? (
                  <select
                    className="import-dialog-folder"
                    aria-labelledby={`${ids}-where`}
                    value={target ?? ""}
                    onChange={(event) => {
                      const chosen = parseNotePath(event.currentTarget.value);
                      setTarget(chosen._tag === "Ok" ? chosen.value : undefined);
                    }}
                  >
                    <option value="">{where(undefined)}</option>
                    {foldersIn(props.entries).map((folder) => (
                      <option key={folder} value={folder}>
                        {where(folder)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <>
                    <span>{where(target)}</span>
                    <button
                      type="button"
                      className="import-dialog-change"
                      onClick={() => setChanging(true)}
                    >
                      {t(importingMessages.change)}
                    </button>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>{t(importingMessages.notes)}</dt>
              <dd>{t(importingMessages.noteCount, { count: summary.notes })}</dd>
            </div>
            <div>
              <dt>{t(importingMessages.others)}</dt>
              <dd>{t(importingMessages.fileCount, { count: summary.others })}</dd>
            </div>
            <div>
              <dt>{t(importingMessages.size)}</dt>
              <dd>{sizeLabel(summary.bytes)}</dd>
            </div>
            {summary.leftOut > 0 && (
              <div>
                <dt>{t(importingMessages.leftOut)}</dt>
                <dd>{t(importingMessages.fileCount, { count: summary.leftOut })}</dd>
              </div>
            )}
          </dl>
          {summary.leftOut > 0 && (
            <p className="import-dialog-left-out">{summary.leftOutNames.join("\u3000")}</p>
          )}
          <p className="dialog-text">{oneTimeCopyText(pending, props.vaultName)}</p>
          <div className="dialog-actions">
            <button type="button" className="button" onClick={() => end(false)}>
              {t(commonMessages.cancel)}
            </button>
            <button type="button" className="button button-primary" onClick={() => end(true)}>
              {t(importingMessages.import)}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
};
