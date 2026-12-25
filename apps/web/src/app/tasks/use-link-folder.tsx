import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { linkedTasksIn, type Task } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { type Notices, useNotices } from "../notice/notices.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useMoveEntry } from "../vault/moving.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { sayWithUndo } from "./delete-task.ts";
import { linkFolder, type LinkServices, type LinkTarget, moveDescription } from "./link-folder.ts";
import { type LinkChoice, LinkFolderDialogs } from "./link-folder-dialogs.tsx";
import { focusOnTasks } from "./task-focus.ts";
import { type TaskStore, useTaskStore } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";

/** The items that link a task to a folder and unlink it, in every menu of a task. */
export const LINK_FOLDER = "連結目錄…";
export const UNLINK_FOLDER = "取消連結目錄";

const NOT_LINKED = "folder-not-linked";
const NOT_MOVED_IN = "description-not-moved";
/** Of all unlinkings: only the last one can be undone. */
const UNLINKED = "folder-unlinked";

/** 取消連結目錄: the task has a description of its own again; no file is touched. */
const unlinkFolder = (store: TaskStore, notices: Notices, { id, title, folder }: Task): void => {
  if (folder === null || !store.change(id, { folder: null })) return;
  void store.flush();
  sayWithUndo(notices, {
    key: UNLINKED,
    text: `「${title}」不再連結「${folder}」，檔案都還在。`,
    title,
    bringBack: () => {
      const { file } = store.getSnapshot();
      const now = file.tasks.find((one) => one.id === id);
      // Linked to another folder since, or this one to another task: that stays.
      if (now?.folder !== null || linkedTasksIn(file).linkedTo(folder).length > 0) return true;
      return store.change(id, { folder });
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
 * linked task still has as its description to its main note. `dialogs` are
 * to be put on the page.
 */
export const useLinkFolder = (): {
  readonly link: (task: Task, rowId: string, folder?: NotePath) => void;
  readonly unlink: (task: Task) => void;
  readonly moveIn: (task: Task, mainNote: NotePath) => Promise<void>;
  readonly openMainNote: (mainNote: NotePath) => void;
  readonly dialogs: ReactNode;
} => {
  const [linking, setLinking] = useState<Linking>();
  const notices = useNotices();
  const navigate = useNavigate();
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

  const openMainNote = (mainNote: NotePath) =>
    void navigate({ to: "/n/$", params: { _splat: mainNote } });

  const linkTo = async (task: Task, target: LinkTarget): Promise<void> => {
    notices.dismiss(NOT_LINKED);
    const linked = await linkFolder(services, task.id, target);
    if (linked._tag === "Err") {
      notices.show({
        key: NOT_LINKED,
        tone: "danger",
        text: `「${task.title}」沒有連結目錄，說明還在任務裡。${linked.error.why}`,
        actions: [
          { label: "再試一次", run: () => void linkTo(task, target) },
          { label: "關閉", run: () => notices.dismiss(NOT_LINKED) },
        ],
      });
      return;
    }
    // Ready to be written in; on a phone the keyboard would cover the rest.
    if (!inPhoneLayout()) {
      const open = openNotes.get(linked.value);
      if (open === undefined) openNotes.focusOnceOpen(linked.value);
      else open.focusAtStart();
    }
    openMainNote(linked.value);
  };

  const onChosen = async (task: Task, { rename, ...target }: LinkChoice) => {
    // It says itself why it could not be renamed.
    if (rename !== undefined && !(await moveEntry(rename, target.mainNote))) return;
    await linkTo(task, target);
  };

  const moveIn = async (task: Task, mainNote: NotePath): Promise<void> => {
    notices.dismiss(NOT_MOVED_IN);
    const moved = await moveDescription(services, task, mainNote);
    if (moved._tag === "Ok") return;
    notices.show({
      key: NOT_MOVED_IN,
      tone: "danger",
      text: `「${task.title}」的說明沒有搬進主筆記。${moved.error.why}`,
      actions: [{ label: "關閉", run: () => notices.dismiss(NOT_MOVED_IN) }],
    });
  };

  return {
    link: (task, rowId, folder) => setLinking({ task, rowId, folder }),
    unlink: (task) => unlinkFolder(store, notices, task),
    moveIn,
    openMainNote,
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
