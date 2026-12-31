import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type PaneItem, sameItem } from "@kushi/core/core/panes/index.ts";
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { CloseIcon } from "../icons.tsx";
import { NoticesInDialog } from "../notice/notice-area.tsx";
import { useNotices } from "../notice/notices.ts";
import { PageMenuSlotProvider } from "../panes/page-menu-slot.ts";
import { usePaneInUse, usePaneItem } from "../panes/panes.tsx";
import { useClickOutside } from "../shell/click-outside.ts";
import { useSeenToGo } from "../shell/floating-motion.ts";
import { focusAndShow } from "../shell/page-focus.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { TaskDetail } from "./task-detail.tsx";
import { focusOnTasks, rowIdOf } from "./task-focus.ts";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks } from "./task-store.ts";
import { taskTitleId } from "./task-title.tsx";
import { useLinkFolder } from "./use-link-folder.tsx";
import { useFinishedHere } from "./use-task-status.ts";
import "../styles/task-dialog.css";

/**
 * Opens the tasks of a page in a dialog over it on a computer (任務的對話框,
 * docs/design-system.md), where its rows have no room to open in: `onOpenOver`
 * is for the rows, `dialog` to be put after them. As the window gets narrow,
 * the task goes on on its page (任務內頁).
 */
export const useTaskDialog = (
  clock: Clock,
  rows: Pick<TaskListProps, "place" | "onOpenPage" | "onDelete">,
): { readonly onOpenOver: (task: Task) => void; readonly dialog: ReactNode } => {
  /** The task it was opened for, and the one it has now. */
  const [opened, setOpened] = useState<{
    readonly from: Task;
    readonly task: Task;
    /** What the pane showed then. */
    readonly over: PaneItem;
  }>();
  const item = usePaneItem();
  const isUsed = usePaneInUse();
  // The browser's back went to another week, say, or something in it opened a pane beside.
  // Put away, it keeps what is typed (`useTaskEditing`).
  if (opened !== undefined && !(isUsed && sameItem(opened.over, item))) setOpened(undefined);
  const phone = usePhoneLayout();

  // Put away in the same moment, the dialog has handed over what is typed in it (`useTaskEditing`).
  const goOnNarrow = useEffectEvent(() => {
    if (opened === undefined) return;
    rows.onOpenPage(opened.task, { task: opened.from, within: undefined });
  });
  useLayoutEffect(() => {
    if (phone) goOnNarrow();
  }, [phone]);

  const titleOf = ({ id }: Task): readonly Element[] => {
    const title = document.getElementById(taskTitleId(rowIdOf(rows.place, id, undefined)));
    return title === null ? [] : [title];
  };
  const close = () => {
    if (opened === undefined) return;
    // Put away, it keeps what is typed (`useTaskEditing`).
    flushSync(() => setOpened(undefined));
    // On whichever day they are by now.
    focusOnTasks([...titleOf(opened.task), ...titleOf(opened.from)]);
  };
  return {
    onOpenOver: (task) => setOpened({ from: task, task, over: item }),
    dialog: opened !== undefined && !phone && (
      <TaskDialog
        task={opened.task}
        clock={clock}
        onOpen={(task) => setOpened({ ...opened, task })}
        onDelete={() => {
          flushSync(() => setOpened(undefined));
          rows.onDelete(opened.task);
        }}
        onClose={close}
      />
    ),
  };
};

const TaskDialog = (props: {
  readonly task: Task;
  readonly clock: Clock;
  readonly onOpen: (task: Task) => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
}) => {
  const { task, clock, onOpen, onDelete, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const seenToGo = useSeenToGo();
  const dialogRef = useCallback(
    (element: HTMLDialogElement) => {
      dialog.current = element;
      const goes = seenToGo(element);
      return () => {
        goes?.();
        dialog.current = null;
      };
    },
    [seenToGo],
  );
  const outside = useClickOutside(dialog, onClose);
  const [menuSlot, setMenuSlot] = useState<HTMLElement | null>(null);
  // Whatever tasks it goes through, as the task page has it for their pages.
  const tasks = useTasks();
  const inPlace = useFinishedHere(tasks);
  const now = tasks.file.tasks.find(({ id }) => id === task.id) ?? task;
  const linking = useLinkFolder({ stays: true });
  const notices = useNotices();

  return (
    <>
      <dialog
        ref={dialogRef}
        className="task-dialog"
        aria-label={taskName(now)}
        {...outside}
        onKeyDownCapture={(event) => {
          // An input method's own Esc, which the browser may take for the dialog's too.
          if (event.key === "Escape" && isCompositionEvent(event.nativeEvent))
            event.preventDefault();
        }}
        onCancel={(event) => {
          // Not one of a dialog in it.
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          onClose();
        }}
        onClose={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="task-dialog-bar">
          <span ref={setMenuSlot} className="task-dialog-menu" />
          <button
            type="button"
            className="top-bar-button"
            aria-label={t(commonMessages.close)}
            title={t(commonMessages.close)}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
        <div className="task-dialog-body">
          <PageMenuSlotProvider value={menuSlot}>
            <TaskDetail
              key={task.id}
              id={task.id}
              clock={clock}
              inPlace={inPlace}
              linking={linking}
              over={{ onOpen, onDelete }}
            />
          </PageMenuSlotProvider>
        </div>
        <NoticesInDialog notices={notices} />
        {linking.dialogs}
      </dialog>
      <ShownWith key={task.id} dialog={dialog} />
    </>
  );
};

/**
 * Shows the dialog as it comes, and puts the focus on the title of each task
 * it has, not typed in yet; what was half typed in it before takes it from
 * there. It comes after the dialog, for that to be there.
 */
const ShownWith = (props: { readonly dialog: RefObject<HTMLDialogElement | null> }) => {
  const { dialog } = props;
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (!element.open) element.showModal();
    const heading = element.querySelector("h1");
    if (heading !== null) focusAndShow(heading, false);
  }, [dialog]);
  return null;
};
