import { useNavigate, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { linkedTasksIn, type Task } from "@kushi/core/core/tasks/index.ts";
import { folderOf, nfc, type NotePath } from "@kushi/core/core/vault/index.ts";
import { type Notices, useNotices } from "../notice/notices.ts";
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

/** The items that link a task to a folder and unlink it, in every menu of a task. */
export const LINK_FOLDER = "連結目錄…";
export const UNLINK_FOLDER = "取消連結目錄";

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
  if (other !== undefined && other.id !== id) return `它已經連結「${other.title}」。`;
  const now = file.tasks.find((one) => one.id === id)?.folder;
  if (now !== undefined && now !== null) return `任務已經連結「${now}」。`;
  const isThere = listing.folders()?.some((one) => nfc(one) === nfc(folder)) ?? false;
  // Not all listed, it is not said to be missing.
  const isGone = !isThere && !listing.provisional() && !listing.failed();
  return isGone ? "找不到這個目錄，可能被搬走或刪掉了。" : undefined;
};

/** 取消連結目錄: the task has a description of its own again; no file is touched. */
const unlinkFolder = (
  store: TaskStore,
  listing: VaultListing,
  notices: Notices,
  { id, title, folder }: Task,
): void => {
  if (folder === null || !store.change(id, { folder: null })) return;
  void store.flush();
  sayWithUndo(notices, {
    key: UNLINKED,
    text: `「${title}」不再連結「${folder}」，檔案都還在。`,
    title,
    bringBack: () => {
      const why = whyNotAgain(store, listing, id, folder);
      if (why === undefined) return store.change(id, { folder });
      notices.show({
        key: NOT_LINKED_AGAIN,
        tone: "warn",
        text: `「${title}」沒有重新連結「${folder}」：${why}`,
        actions: [{ label: "關閉", run: () => notices.dismiss(NOT_LINKED_AGAIN) }],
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
export const useLinkFolder = (): {
  readonly link: (task: Task, rowId: string, folder?: NotePath) => void;
  readonly unlink: (task: Task) => void;
  readonly moveIn: (task: Task, mainNote: NotePath) => Promise<void>;
  readonly openMainNote: (mainNote: NotePath) => void;
  /** Whether `task` is being linked now, and is not to be edited until it is; then it says so. */
  readonly sayBeingLinked: (task: Task) => boolean;
  readonly dialogs: ReactNode;
} => {
  const [linking, setLinking] = useState<Linking>();
  const notices = useNotices();
  const navigate = useNavigate();
  const router = useRouter();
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

  const sayNotLinked = ({ title }: Task, why: string, again: () => void) =>
    notices.show({
      key: NOT_LINKED,
      tone: "danger",
      text: `「${title}」沒有連結目錄，說明還在任務裡。${why}`,
      actions: [
        { label: "再試一次", run: again },
        { label: "關閉", run: () => notices.dismiss(NOT_LINKED) },
      ],
    });

  /** Opens the main note the task was linked to, unless the person is at something else since. */
  const goOn = ({ title }: Task, mainNote: NotePath, startedAt: string) => {
    const open = openNotes.get(mainNote);
    const isElsewhere = open === undefined && router.history.location.pathname !== startedAt;
    if (isElsewhere || isTyping()) {
      if (open !== undefined) return;
      notices.show({
        key: LINKED,
        tone: "info",
        text: `「${title}」連結了「${folderOf(mainNote) ?? ""}」。`,
        actions: [
          {
            label: "打開主筆記",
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
    openMainNote(mainNote);
  };

  /** Links the task as chosen. Gives why not, and what is left to do when it is tried again; undefined when that was said. */
  const linkAs = async (
    task: Task,
    { rename, ...target }: LinkChoice,
    startedAt: string,
  ): Promise<{ readonly error: NotLinked; readonly again: LinkChoice } | undefined> => {
    if (rename !== undefined) {
      const error = await whyNotLinkable(services, task.id, target.mainNote);
      if (error !== undefined) return { error, again: { ...target, rename } };
      // It says itself why it could not be renamed.
      if (!(await moveEntry(rename, target.mainNote))) return undefined;
    }
    const linked = await linkFolder(services, task.id, target);
    if (linked._tag === "Ok") {
      goOn(task, linked.value, startedAt);
      return undefined;
    }
    return { error: linked.error, again: linked.error.again ?? target };
  };

  const onChosen = async (task: Task, choice: LinkChoice): Promise<void> => {
    notices.dismiss(NOT_LINKED);
    const { beingLinked } = store;
    if (beingLinked.has(task.id)) return;
    beingLinked.add(task.id);
    const startedAt = router.history.location.pathname;
    const failed = await linkAs(task, choice, startedAt).finally(() => {
      beingLinked.delete(task.id);
      notices.dismiss(BEING_LINKED);
    });
    if (failed === undefined) return;
    sayNotLinked(task, failed.error.why, () => void onChosen(task, failed.again));
  };

  const sayBeingLinked = ({ id, title }: Task): boolean => {
    if (!store.beingLinked.has(id)) return false;
    notices.show({
      key: BEING_LINKED,
      tone: "info",
      text: `正在連結「${title}」的目錄，連結好才能修改。`,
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
      text: `「${task.title}」的說明沒有搬進主筆記。${moved.error.why}`,
      actions: [{ label: "關閉", run: () => notices.dismiss(NOT_MOVED_IN) }],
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
