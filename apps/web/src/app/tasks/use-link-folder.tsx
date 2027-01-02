import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { inUse, type Pane, sameItem, shownIn } from "@kushi/core/core/panes/index.ts";
import { mainNoteName, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { childPath, folderOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import {
  linkAsChosen,
  type LinkChoice,
  type LinkServices,
  moveDescription,
  unlinkFolder,
} from "@kushi/core/workflows/tasks/link-folder.ts";
import { useNotices } from "../notice/notices.ts";
import { taskShownIn, useOpening, usePanes } from "../panes/panes.tsx";
import { useVaultSettings } from "../settings/vault-settings.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { isTyping } from "../shell/visible-area.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useRecorder } from "../vault/recording.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import {
  dismissNotLinked,
  dismissNotMovedIn,
  sayNotLinked,
  sayNotMovedIn,
  sayUnlinked,
} from "./folder-notices.ts";
import { LinkFolderDialogs } from "./link-folder-dialogs.tsx";
import { focusOnTasks } from "./task-focus.ts";
import { useTaskStore } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { fileNameMessages } from "../vault/file-names.messages.ts";

const LINKED = "folder-linked";
const BEING_LINKED = "folder-being-linked";

/** A task to be linked to a folder. */
type ToLink = {
  readonly task: Task;
  /** The row it is linked from (`rowIdOf`), for the focus to go back to. */
  readonly rowId: string;
};

/** Gives the focus back to the title of the row. */
const focusOnRow = (rowId: string) => {
  const title = document.getElementById(taskTitleId(rowId));
  focusOnTasks(title === null ? [] : [title]);
};

/**
 * Linking tasks to folders (連結目錄): `link` asks for the folder, or makes
 * a main note in the one given, and links it, then opens its main note; `unlink` unlinks it; `moveIn` moves what a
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
  const [linking, setLinking] = useState<ToLink>();
  const notices = useNotices();
  const opening = useOpening();
  const panes = usePanes();
  const settings = useVaultSettings();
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
    recorder: useRecorder(),
    untitled: () => t(fileNameMessages.untitled),
  };

  const openMainNote = (mainNote: NotePath, beside = false) =>
    (beside ? opening.openBeside : opening.open)({ kind: "file", path: mainNote });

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

  const onChosen = async (task: Task, choice: LinkChoice): Promise<void> => {
    dismissNotLinked(notices);
    const startedAt = inUse(panes.now());
    const failed = await linkAsChosen(services, task.id, choice, {
      linked: (mainNote) => {
        if (options.stays !== true) goOn(task, mainNote, startedAt);
      },
      over: () => notices.dismiss(BEING_LINKED),
    });
    if (failed === undefined) return;
    sayNotLinked(notices, task, failed.why, () => void onChosen(task, failed.again));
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
    dismissNotMovedIn(notices);
    const moved = await moveDescription(services, task.id, mainNote);
    if (moved._tag === "Err") sayNotMovedIn(notices, task, moved.error.why);
  };

  return {
    link: (task, rowId, folder) => {
      if (folder === undefined) return setLinking({ task, rowId });
      focusOnRow(rowId);
      const { taskTemplate: template } = settings.getSnapshot();
      void onChosen(task, {
        mainNote: childPath(folder, mainNoteName),
        make: { template, isNewFolder: false },
      });
    },
    unlink: (task) => {
      const unlinked = unlinkFolder(store, services.listing, task);
      if (unlinked !== undefined) sayUnlinked(notices, unlinked);
    },
    moveIn,
    openMainNote,
    sayBeingLinked,
    dialogs: linking !== undefined && (
      <LinkFolderDialogs
        task={linking.task}
        onEnd={(chosen) => {
          flushSync(() => setLinking(undefined));
          focusOnRow(linking.rowId);
          if (chosen !== undefined) void onChosen(linking.task, chosen);
        }}
      />
    ),
  };
};
