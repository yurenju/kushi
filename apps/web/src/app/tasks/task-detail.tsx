import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { removeTask } from "@kushi/core/workflows/tasks/remove-task.ts";
import { useNotices } from "../notice/notices.ts";
import { usePageMenuSlot } from "../panes/page-menu-slot.ts";
import { useOpening } from "../panes/panes.tsx";
import { useLeaving } from "../shell/leaving.ts";
import { useOfferPageMenu } from "../shell/page-menu.ts";
import { focusOnPage, useHeadingFocus } from "../shell/page-focus.ts";
import { usePageText } from "../shell/reading.ts";
import { sayDeleted } from "./delete-task.ts";
import { FolderNotice } from "./folder-notice.tsx";
import { focusNewSubtask } from "./subtask-list.tsx";
import { useTaskBack } from "./task-back.ts";
import { TaskDescription, type TaskDescriptionHandle } from "./task-description.tsx";
import { focusOnTasks } from "./task-focus.ts";
import { TaskHead, TaskSubtasks } from "./task-head.tsx";
import { MenuOfTask, menuOfTask } from "./task-menu.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { taskNoticesIn } from "./task-notices.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import type { TitleBoxHandle } from "./task-title.tsx";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import type { useLinkFolder } from "./use-link-folder.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * 任務內頁 (Task Detail Page, docs/design-system.md): one task on a page of
 * its own in the phone layout, laid out as a main note (主筆記): its title, day
 * and subtasks, and under them its description, read and written as a note.
 * On a computer, a list with no room for it in its rows has the same in a
 * dialog (`TaskDialog`). Another task needs a new key.
 */
export const TaskDetail = (props: {
  readonly id: string;
  readonly clock: Clock;
  /** As `useTaskList` takes it. */
  readonly inPlace: ReadonlySet<string>;
  /** As `useTaskList` takes it. */
  readonly linking: ReturnType<typeof useLinkFolder>;
  /** What it does otherwise in a dialog over a list of tasks on a computer (`TaskDialog`). */
  readonly over?: {
    /** Another task, one under it or the one above, takes its place. */
    readonly onOpen: (task: Task) => void;
    /** What is typed is kept, and the task is to be deleted. */
    readonly onDelete: () => void;
  };
}) => {
  const { id, clock, inPlace, linking, over: inDialog } = props;
  const store = useTaskStore();
  const notices = useNotices();
  const { off } = useTasks();
  const { listed, rows, over } = useTaskList(clock, { pageOf: id, inPlace, linking });
  const goBack = useTaskBack();
  /** Deleted here: it stays on screen until the page before is there. */
  const [deleted, setDeleted] = useState<Task>();
  const task = deleted ?? listed.file.tasks.find((one) => one.id === id && !one.deleted);
  if (task === undefined) {
    if (off?._tag === "NotRead") return null;
    return off === undefined ? (
      <TaskGone />
    ) : (
      <div className="daily-tasks main-note-top">
        <TasksOffNotice off={off} onRetry={() => void store.read()} />
      </div>
    );
  }
  const onDelete: TaskListProps["onDelete"] = (one) => {
    if (one.id !== id) return rows.onDelete(one, id);
    if (!rows.editing.finish()) return undefined;
    if (inDialog !== undefined) return inDialog.onDelete();
    flushSync(() => setDeleted(task));
    const removal = removeTask(store, taskNoticesIn(notices), id);
    if (removal === undefined) {
      setDeleted(undefined);
      return undefined;
    }
    goBack(id);
    return sayDeleted(notices, removal, () => focusOnTasks([]));
  };
  // Where a task belongs goes to its page here (`ParentsOf`).
  const list: TaskListProps = {
    ...rows,
    onDelete,
    onGoTo: () => {},
    ...(inDialog === undefined
      ? {}
      : { onOpenOver: inDialog.onOpen, onOpenParent: inDialog.onOpen }),
  };
  return (
    <>
      <TaskOnPage task={task} list={list} goesToMainNote={inDialog === undefined} />
      {over}
    </>
  );
};

/** In place of a task that is not there, or was deleted, on another device say. */
const TaskGone = () => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  // In a dialog too: what had the focus is gone with the task.
  useLayoutEffect(() => focusOnPage(heading.current), [heading]);
  return (
    <div className="main-hint">
      <h1 ref={heading}>{t(tasksMessages.gone)}</h1>
    </div>
  );
};

const TaskOnPage = (props: {
  readonly task: Task;
  readonly list: TaskListProps;
  /** Whether the main note (主筆記) of a linked task takes the page's place. */
  readonly goesToMainNote: boolean;
}) => {
  const { task, list } = props;
  const { editing, folders } = list;
  const store = useTaskStore();
  const { off, beingLinked } = useTasks();
  const opening = useOpening();
  const menuSlot = usePageMenuSlot();
  const page = useRef<HTMLDivElement>(null);
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const title = useRef<TitleBoxHandle>(null);
  const text = useRef<HTMLDivElement>(null);
  const description = useRef<TaskDescriptionHandle>(null);
  const editable = list.onSetStatus !== undefined;
  const edited = editing.taskId === task.id;
  useOfferPageMenu(
    editable ? { title: taskName(task), groups: menuOfTask(task, list) } : undefined,
  );
  useLeaving(page, edited, () => void editing.finish());

  const state = folders.stateOf(task);
  const mainNote = state?._tag === "Opens" ? state.mainNote : undefined;
  // Linked to a folder, just now even: its main note is its page. Once nothing is typed here any more.
  const toMainNote = props.goesToMainNote && !edited ? mainNote : undefined;
  useLayoutEffect(() => {
    if (toMainNote !== undefined) opening.turnInto({ kind: "file", path: toMainNote });
  }, [toMainNote, opening]);

  // What was typed in it on another page, as the window was wide say, goes on here.
  const goOn = useEffectEvent(() => {
    if (store.halfEdited.has(task.id)) editing.start(task);
  });
  useLayoutEffect(() => {
    let isHere = true;
    queueMicrotask(() => {
      if (isHere) goOn();
    });
    return () => {
      isHere = false;
    };
  }, []);

  /** Asked, not drawn: a second letter may come before the page is drawn anew. */
  const isBegun = () => editing.typed() !== undefined;
  const editTitle = () => {
    if (isBegun()) title.current?.focusAtEnd();
    else if (editable) editing.start(task, undefined, "title");
  };
  const focusFirst = () => {
    const field = editing.lastFocused();
    if (field === "title") title.current?.focusAtEnd();
    if (field === "newSubtask") focusNewSubtask(list.place, task.id);
    // A tap in it has put the caret where it is to be.
    if (field === "description" && text.current?.contains(document.activeElement) !== true) {
      description.current?.focusAtEnd();
    }
  };
  /** The typing is over, by a key: the page stays. */
  const end = () => {
    flushSync(() => editing.end(task, false));
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    focusOnPage(heading.current);
  };
  const keepAndEnd = () => {
    if (editing.keepTyped()) end();
  };

  /** What the editor has now, once something was typed or checked in it. */
  const [inEditor, setInEditor] = useState<string>();
  const [drawn, setDrawn] = useState({ version: 0, text: task.description });
  if (drawn.text !== task.description) {
    const isThere = inEditor === task.description;
    setDrawn({ version: drawn.version + (isThere ? 0 : 1), text: task.description });
    if (!isThere) setInEditor(undefined);
  }

  const hasText = task.folder === null || task.description !== "";
  const canWrite = hasText && editable && !beingLinked.has(task.id);
  const { reading, end: endWriting } = usePageText({
    canWrite,
    startsWriting: () => store.halfEdited.has(task.id),
    begin: (point) => description.current?.beginWriting(point),
    end: () => {
      description.current?.endWriting();
      if (isBegun() && editing.keepTyped()) flushSync(() => editing.end(task, false));
    },
  });

  return (
    <div
      ref={page}
      className="task-detail"
      onFocus={({ target }) => {
        // A new subtask half typed goes on in the row as the window gets wide, as the rest does.
        if (!editable || isBegun() || !(target instanceof HTMLInputElement)) return;
        if (target.closest(".task-add-row") === null) return;
        editing.start(task);
        editing.onFocus("newSubtask");
      }}
    >
      <div className="daily-tasks main-note-top">
        <TaskHead
          heading={heading}
          title={title}
          task={task}
          list={list}
          onEdit={editTitle}
          onOpened={focusFirst}
          onEnd={end}
          onDown={() => description.current?.focusAtStart()}
        />
        <TaskSubtasks task={task} list={list} onEscape={keepAndEnd} />
        {off !== undefined && <TasksOffNotice off={off} onRetry={() => void store.read()} />}
        {state !== undefined && (
          <FolderNotice
            state={state}
            onOpen={folders.onOpen}
            onLink={editable ? (folder) => folders.onLink(task, undefined, folder) : undefined}
            onUnlink={() => folders.onUnlink(task)}
          />
        )}
      </div>
      {hasText && (
        <div ref={text} className="task-detail-text">
          <TaskDescription
            // The editor has the text once it is there: changed on another device, it is another
            // one. While it is typed in, the task stays as it was, and becomes what the editor has.
            key={drawn.version}
            ref={description}
            of={task.id}
            asPage
            startsWith={() =>
              editing.typed()?.description ??
              store.halfEdited.textOf(task.id)?.description ??
              task.description
            }
            // Linked meanwhile, the page goes, and what is typed would go with it.
            readOnly={!editable || beingLinked.has(task.id)}
            reading={reading}
            onType={(typed) => {
              setInEditor(typed);
              const wasBegun = isBegun();
              if (!isBegun()) {
                // Only following a file that moved, as the task itself did.
                const { file } = store.getSnapshot();
                if (file.tasks.find(({ id }) => id === task.id)?.description === typed) return;
                editing.start(task);
              }
              editing.onType({ description: typed });
              // A box checked while it is read is all there is to it. Not within the editor's own doing.
              if (reading && !wasBegun) queueMicrotask(() => void editing.finish());
            }}
            onFocus={() => {
              if (isBegun()) editing.onFocus("description");
              else if (editable) editing.start(task, undefined, "description");
            }}
            onUp={editTitle}
            onEscape={() => {
              endWriting();
              keepAndEnd();
            }}
            onOpenLink={() => editing.keepTyped()}
          />
        </div>
      )}
      {menuSlot !== null &&
        editable &&
        createPortal(<MenuOfTask className="top-bar-button" task={task} list={list} />, menuSlot)}
    </div>
  );
};
