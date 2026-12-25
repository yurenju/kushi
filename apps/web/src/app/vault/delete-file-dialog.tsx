import { useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { DeleteDialog } from "./delete-dialog.tsx";
import { aboutFile } from "./delete-question.ts";
import { useDeleteEntry, useTrash } from "./deleting.ts";

/**
 * 刪除 for the file at `path`, from ⋯, the command palette or the note list:
 * asks first, and confirmed, deletes it (`useDeleteEntry`). Mounted, it is
 * open: unmount it on `onEnd`. The file tree, which deletes folders too, has
 * its own.
 */
export const DeleteFileDialog = (props: {
  readonly path: NotePath;
  /** The dialog closed, confirmed or not. */
  readonly onEnd: () => void;
  /** Nothing is at `path` any more; called before the vault is listed again. */
  readonly onGone?: () => void;
}) => {
  const { path, onEnd, onGone } = props;
  const trash = useTrash();
  const deleteEntry = useDeleteEntry();
  const [question] = useState(() => aboutFile(path));
  return (
    <DeleteDialog
      question={question}
      explanation={trash.explanation}
      onDelete={() => {
        onEnd();
        void deleteEntry(trash, { kind: "file", path }, onGone);
      }}
      onCancel={onEnd}
    />
  );
};
