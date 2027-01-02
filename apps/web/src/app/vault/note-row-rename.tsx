import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { cleanTitle, taskOfMainNote } from "@kushi/core/core/tasks/index.ts";
import { entriesIn, folderOf, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { cleanNoteTitle } from "@kushi/core/editor/core/index.ts";
import { useInPlaceBox } from "../shell/in-place-box.ts";
import { useTagSuggestions } from "../tasks/tag-suggestions.tsx";
import { useTasks } from "../tasks/task-store.ts";
import { tasksMessages } from "../tasks/tasks.messages.ts";
import { namingMessages } from "./naming.messages.ts";
import { RenameBox } from "./rename-box.tsx";
import { useVaultListing } from "./vault-listing.ts";
import { t } from "../../lib/i18n/index.ts";

/** Renaming in a row of the note list ended: with the new name, or undefined to leave it; `refocus` from the keyboard. */
type OnEnd = (name: string | undefined, refocus: boolean) => void;

/** A box a title is typed over in: any text can be one. Emptied, it stays as it was; `clean` makes one of what was typed. */
const useTitleBox = (title: string, clean: (typed: string) => string | undefined, onEnd: OnEnd) => {
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);
  const { boxProps } = useInPlaceBox({
    onEnd: (how) => {
      const typed = clean(box.current?.value ?? "");
      const isLeft = how === "escape" || typed === undefined || typed === "" || typed === title;
      onEnd(isLeft ? undefined : typed, how !== "blur");
    },
  });
  return { box, boxProps };
};

/** The box the title (筆記標題) of a note is edited in, its property `title`. */
const NoteTitleBox = (props: { readonly title: string; readonly onEnd: OnEnd }) => {
  const { box, boxProps } = useTitleBox(props.title, cleanNoteTitle, props.onEnd);
  return (
    <div className="file-tree-rename">
      <input
        ref={box}
        className="file-tree-rename-box"
        aria-label={t(namingMessages.noteTitle)}
        defaultValue={props.title}
        spellCheck={false}
        autoComplete="off"
        data-1p-ignore
        {...boxProps}
      />
    </div>
  );
};

/** The box a main note (主筆記) is renamed in: its task's title, which any text can be. Emptied, it stays as it was. */
const TaskTitleBox = (props: { readonly title: string; readonly onEnd: OnEnd }) => {
  const { title, onEnd } = props;
  const { box, boxProps } = useTitleBox(title, cleanTitle, onEnd);
  const tags = useTagSuggestions(box);
  return (
    <div className="file-tree-rename">
      <input
        ref={box}
        className="file-tree-rename-box"
        aria-label={t(tasksMessages.titleBox)}
        defaultValue={title}
        autoComplete="off"
        data-1p-ignore
        {...tags.boxProps}
        {...boxProps}
        onKeyDown={(event) => {
          if (!tags.onKey(event)) boxProps.onKeyDown(event);
        }}
      />
      {tags.list}
    </div>
  );
};

/**
 * In place of the name of the note at `path` while it is renamed in the note
 * list: its file's name as in the file tree, or, for a main note, the title
 * of its task, with the tags its row does not show; or its own `title`, when
 * it is that which is edited.
 */
export const NoteRowRename = (props: {
  readonly path: NotePath;
  readonly isMainNote: boolean;
  readonly title: string | undefined;
  readonly onEnd: OnEnd;
}) => {
  const { path, isMainNote, title, onEnd } = props;
  const listing = useVaultListing();
  const tree = useSyncExternalStore(listing.subscribe, listing.tree) ?? [];
  const mainNotes = useSyncExternalStore(listing.subscribe, listing.mainNotes);
  const { file } = useTasks();
  const task = isMainNote ? taskOfMainNote(file, path, mainNotes) : undefined;
  if (title !== undefined) return <NoteTitleBox title={title} onEnd={onEnd} />;
  if (task !== undefined) return <TaskTitleBox title={task.title} onEnd={onEnd} />;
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
