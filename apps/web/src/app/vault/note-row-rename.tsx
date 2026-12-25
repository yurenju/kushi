import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { cleanTitle } from "@kushi/core/core/tasks/index.ts";
import { entriesIn, folderOf, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { useInPlaceBox } from "../shell/in-place-box.ts";
import { tasksMessages } from "../tasks/tasks.messages.ts";
import { RenameBox } from "./rename-box.tsx";
import { useVaultListing } from "./vault-listing.ts";
import { t } from "../../lib/i18n/index.ts";

/** Renaming in a row of the note list ended: with the new name, or undefined to leave it; `refocus` from the keyboard. */
type OnEnd = (name: string | undefined, refocus: boolean) => void;

/** The box a main note (主筆記) is renamed in: its task's title, which any text can be. Emptied, it stays as it was. */
const TaskTitleBox = (props: { readonly title: string; readonly onEnd: OnEnd }) => {
  const { title, onEnd } = props;
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);
  const { boxProps } = useInPlaceBox({
    onEnd: (how) => {
      const typed = cleanTitle(box.current?.value ?? "");
      onEnd(how === "escape" || typed === title ? undefined : typed, how !== "blur");
    },
  });
  return (
    <div className="file-tree-rename">
      <input
        ref={box}
        className="file-tree-rename-box"
        aria-label={t(tasksMessages.titleBox)}
        defaultValue={title}
        autoComplete="off"
        {...boxProps}
      />
    </div>
  );
};

/**
 * In place of the name of the note at `path` while it is renamed in the note
 * list: its file's name as in the file tree, or, for a main note, the title
 * of its task, as the row says it.
 */
export const NoteRowRename = (props: {
  readonly path: NotePath;
  readonly taskTitle: string | undefined;
  readonly onEnd: OnEnd;
}) => {
  const { path, taskTitle, onEnd } = props;
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree) ?? [];
  if (taskTitle !== undefined) return <TaskTitleBox title={taskTitle} onEnd={onEnd} />;
  return (
    <RenameBox
      name={nameOf(path)}
      others={entriesIn(tree, folderOf(path)).flatMap((entry) =>
        entry.path === path ? [] : [entry.name],
      )}
      onEnd={onEnd}
    />
  );
};
