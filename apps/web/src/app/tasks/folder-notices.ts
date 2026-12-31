/** What is said of linking a task to a folder (連結目錄), and of why it is not linked. */
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import type { Unlinked, WhyNotLinked } from "@kushi/core/workflows/tasks/link-folder.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import type { NoticeAction, Notices } from "../notice/notices.ts";
import { sayWithUndo } from "./say-with-undo.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { tasksOffReason } from "./tasks-off-notice.tsx";

const NOT_LINKED = "folder-not-linked";
const NOT_MOVED_IN = "description-not-moved";
/** Of all unlinkings: only the last one can be undone. */
const UNLINKED = "folder-unlinked";
const NOT_LINKED_AGAIN = "folder-not-linked-again";

const closing = (notices: Notices, key: string): NoticeAction => ({
  label: t(commonMessages.close),
  run: () => notices.dismiss(key),
});

const wordsOf = (why: WhyNotLinked): string =>
  match(why, {
    NoteNotFound: ({ path }) => t(taskFoldersMessages.noteNotFound, { path }),
    NoteNotText: ({ path }) => t(taskFoldersMessages.noteNotText, { path }),
    NoteNotRead: ({ path }) => t(taskFoldersMessages.noteNotRead, { path }),
    NoteKeepsChanging: ({ path }) => t(taskFoldersMessages.noteKeepsChanging, { path }),
    NoteTooLarge: ({ path }) => t(taskFoldersMessages.noteTooLarge, { path }),
    NoteNotWritten: ({ path }) => t(taskFoldersMessages.noteNotWritten, { path }),
    NoteUnsaved: ({ path }) => t(taskFoldersMessages.noteUnsaved, { path }),
    NameInTheWay: ({ path }) => t(taskFoldersMessages.nameInTheWay, { path }),
    TemplateNotRead: ({ template }) =>
      t(taskFoldersMessages.templateNotRead, { template: withoutNoteExtension(template) }),
    TasksOff: ({ off }) => tasksOffReason(off) ?? t(taskFoldersMessages.tasksNotReadYet),
    TasksReadOnly: () => t(taskFoldersMessages.tasksReadOnly),
    TaskDeleted: () => t(taskFoldersMessages.taskDeleted),
    LinkedTo: ({ other }) => t(taskFoldersMessages.linkedTo, { title: taskName(other) }),
    NeedsFolder: () => t(taskFoldersMessages.needsFolder),
  });

/** Says that `task` was not linked, and why; `again` tries once more. */
export const sayNotLinked = (
  notices: Notices,
  task: Task,
  why: WhyNotLinked,
  again: () => void,
): void =>
  notices.show({
    key: NOT_LINKED,
    tone: "danger",
    text: t(taskFoldersMessages.notLinked, { title: taskName(task), why: wordsOf(why) }),
    actions: [{ label: t(commonMessages.tryAgain), run: again }, closing(notices, NOT_LINKED)],
  });

/** Takes away what `sayNotLinked` says: a link is tried now. */
export const dismissNotLinked = (notices: Notices): void => notices.dismiss(NOT_LINKED);

/** Says that the description of `task` was not moved into its main note, and why. */
export const sayNotMovedIn = (notices: Notices, task: Task, why: WhyNotLinked): void =>
  notices.show({
    key: NOT_MOVED_IN,
    tone: "danger",
    text: t(taskFoldersMessages.notMovedIn, { title: taskName(task), why: wordsOf(why) }),
    actions: [closing(notices, NOT_MOVED_IN)],
  });

/** Takes away what `sayNotMovedIn` says: it is tried now. */
export const dismissNotMovedIn = (notices: Notices): void => notices.dismiss(NOT_MOVED_IN);

/** Says that a task was unlinked, and offers 復原; when that does nothing, why. */
export const sayUnlinked = (notices: Notices, { task, folder, linkAgain }: Unlinked): void => {
  const title = taskName(task);
  /** Says why it is not linked again. */
  const say = (why: string): true => {
    notices.show({
      key: NOT_LINKED_AGAIN,
      tone: "warn",
      text: t(taskFoldersMessages.notLinkedAgain, { title, folder, why }),
      actions: [closing(notices, NOT_LINKED_AGAIN)],
    });
    return true;
  };
  sayWithUndo(notices, {
    key: UNLINKED,
    text: t(taskFoldersMessages.unlinked, { title, folder }),
    title,
    bringBack: () =>
      match(linkAgain(), {
        Ok: () => true,
        Err: ({ error }) =>
          match(error, {
            FolderLinked: ({ other }) =>
              say(t(taskFoldersMessages.folderLinkedTo, { title: taskName(other) })),
            TaskLinked: ({ folder: now }) =>
              say(t(taskFoldersMessages.taskLinkedTo, { folder: now })),
            FolderGone: () => say(t(taskFoldersMessages.folderGone)),
            // Said by `sayWithUndo`.
            TasksReadOnly: () => false,
          }),
      }),
    onUndone: () => {},
  });
};
