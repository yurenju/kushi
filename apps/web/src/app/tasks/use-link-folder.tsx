import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { inUse, type Pane, sameItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { linkedTasksIn, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { folderOf, nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { type Notices, useNotices } from "../notice/notices.ts";
import { taskShownIn, useOpening, usePanes } from "../panes/panes.tsx";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { isTyping } from "../shell/visible-area.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useMoveEntry } from "../vault/moving.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing, type VaultListing } from "../vault/vault-listing.ts";
import { sayWithUndo } from "./say-with-undo.ts";
import {
  linkFolder,
  type LinkServices,
  moveDescription,
  type NotLinked,
  whyNotLinkable,
} from "./link-folder.ts";
import { type LinkChoice, LinkFolderDialogs } from "./link-folder-dialogs.tsx";
import { focusOnTasks } from "./task-focus.ts";
import { type TaskStore, useTaskStore } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

const NOT_LINKED = "folder-not-linked";
const LINKED = "folder-linked";
const BEING_LINKED = "folder-being-linked";
const NOT_MOVED_IN = "description-not-moved";
/** Of all unlinkings: only the last one can be undone. */
const UNLINKED = "folder-unlinked";
const NOT_LINKED_AGAIN = "folder-not-linked-again";

/** Why the task `id`, unlinked from `folder`, is not linked to it again, as things are now; undefined when it can be. */
const whyNotAgain = (
  store: TaskStore,
  listing: VaultListing,
  id: string,
  folder: NotePath,
): string | undefined => {
  const { file } = store.getSnapshot();
  const [other] = linkedTasksIn(file).linkedTo(folder);
  if (other !== undefined && other.id !== id)
    return t(taskFoldersMessages.folderLinkedTo, { title: taskName(other) });
  const now = file.tasks.find((one) => one.id === id)?.folder;
  if (now !== undefined && now !== null)
    return t(taskFoldersMessages.taskLinkedTo, { folder: now });
  const isThere = listing.folders()?.some((one) => nfc(one) === nfc(folder)) ?? false;
  // Not all listed, it is not said to be missing.
  const isGone = !isThere && !listing.provisional() && !listing.failed();
  return isGone ? t(taskFoldersMessages.folderGone) : undefined;
};

/** 取消連結目錄: the task has a description of its own again; no file is touched. */
const unlinkFolder = (
  store: TaskStore,
  listing: VaultListing,
  notices: Notices,
  task: Task,
): void => {
  const { id, folder } = task;
  const title = taskName(task);
  if (folder === null || !store.change(id, { folder: null })) return;
  void store.flush();
  sayWithUndo(notices, {
    key: UNLINKED,
    text: t(taskFoldersMessages.unlinked, { title, folder }),
    title,
    bringBack: () => {
      const why = whyNotAgain(store, listing, id, folder);
      if (why === undefined) return store.change(id, { folder });
      notices.show({
        key: NOT_LINKED_AGAIN,
        tone: "warn",
        text: t(taskFoldersMessages.notLinkedAgain, { title, folder, why }),
        actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(NOT_LINKED_AGAIN) }],
      });
      return true;
    },
    onUndone: () => {},
  });
};

/** A task to be linked to a folder. */
type Linking = {
  readonly task: Task;
  /** The row it is linked from (`rowIdOf`), for the focus to go back to. */
  readonly rowId: string;
  /** A folder chosen already, which has no main note. */
  readonly folder: NotePath | undefined;
};

/**
 * Linking tasks to folders (連結目錄): `link` asks for the folder and links
 * it, then opens its main note; `unlink` unlinks it; `moveIn` moves what a
 * linked task still has as its description to its main note. Who went
 * elsewhere meanwhile, or is typing something, is only told that it is
 * linked. `dialogs` are to be put on the page.
 */
export const useLinkFolder = (
  options: {
    /** Whether the task linked stays where it is shown, and its main note does not open by itself. */
    readonly stays?: boolean;
  } = {},
): {
  readonly link: (task: Task, rowId: string, folder?: NotePath) => void;
  readonly unlink: (task: Task) => void;
  readonly moveIn: (task: Task, mainNote: NotePath) => Promise<void>;
  /** In place of what the pane shows, or `beside` it. */
  readonly openMainNote: (mainNote: NotePath, beside?: boolean) => void;
  /** Whether `task` is being linked now, and is not to be edited until it is; then it says so. */
  readonly sayBeingLinked: (task: Task) => boolean;
  readonly dialogs: ReactNode;
} => {
  const [linking, setLinking] = useState<Linking>();
  const notices = useNotices();
  const opening = useOpening();
  const panes = usePanes();
  const moveEntry = useMoveEntry();
  const store = useTaskStore();
  const { autosaves, clock, openNotes } = useSaving();
  const services: LinkServices = {
    vault: useVault(),
    store,
    listing: useVaultListing(),
    autosaves,
    openNotes,
    comingBack: useComingBack(),
    clock,
  };

  const openMainNote = (mainNote: NotePath, beside = false) =>
    (beside ? opening.openBeside : opening.open)({ kind: "file", path: mainNote });

  const sayNotLinked = (task: Task, why: string, again: () => void) =>
    notices.show({
      key: NOT_LINKED,
      tone: "danger",
      text: t(taskFoldersMessages.notLinked, { title: taskName(task), why }),
      actions: [
        { label: t(commonMessages.tryAgain), run: again },
        { label: t(commonMessages.close), run: () => notices.dismiss(NOT_LINKED) },
      ],
    });

  /** Whether the person is still at what the pane showed that was in use then. */
  const isAt = (then: Pane): boolean => {
    const now = inUse(panes.now());
    return now.id === then.id && sameItem(shownIn(now), shownIn(then));
  };

  /** Opens the main note the task was linked to, unless the person is at something else since. */
  const goOn = (task: Task, mainNote: NotePath, startedAt: Pane) => {
    const shown = shownIn(inUse(panes.now()));
    // The task's own page (任務內頁) went on to it already.
    if (inPhoneLayout() && shown.kind === "file" && shown.path === mainNote) return;
    const open = openNotes.get(mainNote)?.inPane();
    const isElsewhere = open === undefined && !isAt(startedAt);
    if (isElsewhere || isTyping()) {
      if (open !== undefined) return;
      notices.show({
        key: LINKED,
        tone: "info",
        text: t(taskFoldersMessages.linked, {
          title: taskName(task),
          folder: folderOf(mainNote) ?? "",
        }),
        actions: [
          {
            label: t(taskFoldersMessages.openMainNote),
            run: () => {
              notices.dismiss(LINKED);
              openMainNote(mainNote);
            },
          },
        ],
      });
      return;
    }
    // Ready to be written in; on a phone the keyboard would cover the rest.
    if (!inPhoneLayout()) {
      if (open === undefined) openNotes.focusOnceOpen(mainNote);
      else open.focusAtStart();
    }
    // Linked, a task has no page of its own any more: its main note is in the place of that.
    if (inPhoneLayout() && taskShownIn(shown) === task.id) {
      opening.turnInto({ kind: "file", path: mainNote });
    } else openMainNote(mainNote);
  };

  /** Links the task as chosen. Gives why not, and what is left to do when it is tried again; undefined when that was said. */
  const linkAs = async (
    task: Task,
    { rename, ...target }: LinkChoice,
    startedAt: Pane,
  ): Promise<{ readonly error: NotLinked; readonly again: LinkChoice } | undefined> => {
    if (rename !== undefined) {
      const error = await whyNotLinkable(services, task.id, target.mainNote);
      if (error !== undefined) return { error, again: { ...target, rename } };
      // It says itself why it could not be renamed.
      if (!(await moveEntry(rename, target.mainNote))) return undefined;
    }
    const linked = await linkFolder(services, task.id, target);
    if (linked._tag === "Ok") {
      if (options.stays !== true) goOn(task, linked.value, startedAt);
      return undefined;
    }
    return { error: linked.error, again: linked.error.again ?? target };
  };

  const onChosen = async (task: Task, choice: LinkChoice): Promise<void> => {
    notices.dismiss(NOT_LINKED);
    if (store.getSnapshot().beingLinked.has(task.id)) return;
    store.setBeingLinked(task.id, true);
    const startedAt = inUse(panes.now());
    const failed = await linkAs(task, choice, startedAt).finally(() => {
      store.setBeingLinked(task.id, false);
      notices.dismiss(BEING_LINKED);
    });
    if (failed === undefined) return;
    sayNotLinked(task, failed.error.why, () => void onChosen(task, failed.again));
  };

  const sayBeingLinked = (task: Task): boolean => {
    if (!store.getSnapshot().beingLinked.has(task.id)) return false;
    notices.show({
      key: BEING_LINKED,
      tone: "info",
      text: t(taskFoldersMessages.linking, { title: taskName(task) }),
    });
    return true;
  };

  const moveIn = async (task: Task, mainNote: NotePath): Promise<void> => {
    notices.dismiss(NOT_MOVED_IN);
    const moved = await moveDescription(services, task.id, mainNote);
    if (moved._tag === "Ok") return;
    notices.show({
      key: NOT_MOVED_IN,
      tone: "danger",
      text: t(taskFoldersMessages.notMovedIn, { title: taskName(task), why: moved.error.why }),
      actions: [{ label: t(commonMessages.close), run: () => notices.dismiss(NOT_MOVED_IN) }],
    });
  };

  return {
    link: (task, rowId, folder) => setLinking({ task, rowId, folder }),
    unlink: (task) => unlinkFolder(store, services.listing, notices, task),
    moveIn,
    openMainNote,
    sayBeingLinked,
    dialogs: linking !== undefined && (
      <LinkFolderDialogs
        task={linking.task}
        folder={linking.folder}
        onEnd={(chosen) => {
          flushSync(() => setLinking(undefined));
          const title = document.getElementById(taskTitleId(linking.rowId));
          focusOnTasks(title === null ? [] : [title]);
          if (chosen !== undefined) void onChosen(linking.task, chosen);
        }}
      />
    ),
  };
};
