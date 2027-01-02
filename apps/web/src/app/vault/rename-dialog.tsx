import { useId, useRef, useState, useSyncExternalStore } from "react";
import {
  checkEntryName,
  childPath,
  entriesIn,
  folderOf,
  nameOf,
  type NotePath,
  splitExtension,
} from "@kushi/core/core/vault/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { commandMenuTitle } from "../shell/command-title.ts";
import { DialogOrSheet } from "../shell/dialog-or-sheet.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { useMoveEntry } from "./moving.ts";
import { namingMessages } from "./naming.messages.ts";
import { problemText } from "./rename-box.tsx";
import { useVaultListing } from "./vault-listing.ts";

/**
 * 改名 for the file at `path`, from ⋯ or the command palette, where its page
 * has no name to edit in place as a note has: a canvas (白板). Its name with
 * the extension, the part before that selected, as in the file tree
 * (`RenameBox`). Mounted, it is open: unmount it on `onEnd`.
 */
export const RenameDialog = (props: { readonly path: NotePath; readonly onEnd: () => void }) => {
  const { path, onEnd } = props;
  const name = nameOf(path);
  const phone = usePhoneLayout();
  const ids = useId();
  const box = useRef<HTMLInputElement>(null);
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree);
  const moveEntry = useMoveEntry();
  const [value, setValue] = useState(name);
  const others = entriesIn(tree ?? [], folderOf(path)).flatMap((entry) =>
    entry.path === path ? [] : [entry.name],
  );
  const checked = value === name ? undefined : checkEntryName(value, others);
  const problem = checked?._tag === "Err" ? problemText(checked.error) : undefined;
  const rename = (
    <button type="submit" className="button button-primary" disabled={problem !== undefined}>
      {commandMenuTitle("renameNote")}
    </button>
  );
  return (
    <DialogOrSheet
      title={commandMenuTitle("renameNote")}
      className="rename-dialog"
      focusOn={() => ({
        focus: () => {
          box.current?.focus();
          box.current?.setSelectionRange(0, splitExtension(name)[0].length);
        },
      })}
      onClose={onEnd}
    >
      {(end) => (
        <form
          className="rename-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (problem !== undefined) return;
            end(() => {
              onEnd();
              if (value !== name) void moveEntry(path, childPath(folderOf(path), value));
            });
          }}
        >
          <input
            ref={box}
            className="text-field"
            aria-label={t(namingMessages.newName)}
            aria-invalid={problem !== undefined}
            aria-describedby={problem === undefined ? undefined : `${ids}-problem`}
            value={value}
            spellCheck={false}
            autoComplete="off"
            data-1p-ignore
            onChange={(event) => setValue(event.currentTarget.value)}
          />
          {problem !== undefined && (
            <p id={`${ids}-problem`} className="rename-problem">
              {problem}
            </p>
          )}
          {phone ? (
            rename
          ) : (
            <div className="dialog-actions">
              <button type="button" className="button" onClick={() => end(onEnd)}>
                {t(commonMessages.cancel)}
              </button>
              {rename}
            </div>
          )}
        </form>
      )}
    </DialogOrSheet>
  );
};
