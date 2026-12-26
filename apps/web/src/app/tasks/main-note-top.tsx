import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { openCount, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { dragsFile } from "../canvas/drags-file.ts";
import { taskPageAt, useOpening, usePaneSelf } from "../panes/panes.tsx";
import { useLeaving } from "../shell/leaving.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import type { NoteNameHandle } from "../vault/note-name.tsx";
import { useSaving } from "../vault/saving-context.ts";
import { FinishedDay } from "./finished-tasks.tsx";
import { SubtaskList } from "./subtask-list.tsx";
import { TaskCheck } from "./task-check.tsx";
import { TaskDate } from "./task-date.tsx";
import { rowIdOf } from "./task-focus.ts";
import { TaskMenu } from "./task-menu.tsx";
import { Opened, ParentsOf, type TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { taskTitleId, TitleBox, type TitleBoxHandle } from "./task-title.tsx";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

type MainNoteTopProps = {
  /** The ID of the task whose main note it is. */
  readonly taskId: string;
  /** Where the main note is. */
  readonly path: NotePath;
  readonly clock: Clock;
  readonly nameRef: RefObject<NoteNameHandle | null>;
};

/**
 * What a main note (主筆記) has above its text (專案畫面 in
 * docs/design-system.md), in place of the note's name: its task's title, day
 * and subtasks. None of it is in the note.
 */
export const MainNoteTop = (props: MainNoteTopProps) => {
  const { taskId } = props;
  const store = useTaskStore();
  const { off } = useTasks();
  const { listed, rows, moveIn, over } = useTaskList(props.clock, taskId);
  const opening = useOpening();
  const task = listed.file.tasks.find(({ id }) => id === taskId);
  if (task === undefined) return null;
  const list: TaskListProps = {
    ...rows,
    onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
  };
  const editable = rows.onSetStatus !== undefined;
  const below = rows.subtasks.below(task);
  return (
    <div className="daily-tasks main-note-top">
      <Head {...props} task={task} list={list} />
      <section className="task-group" aria-label={t(tasksMessages.subtasks)}>
        {below.length > 0 && (
          <header className="task-group-head">
            <h2 className="task-group-name">{t(tasksMessages.subtasks)}</h2>
            <span
              className="task-group-count"
              aria-label={t(tasksMessages.openSubtasks, { count: openCount(below) })}
            >
              {openCount(below)}
            </span>
          </header>
        )}
        <SubtaskList {...list} task={task} within={task.id} />
      </section>
      {off !== undefined && <TasksOffNotice off={off} onRetry={() => void store.read()} />}
      {task.description !== "" && (
        <section className="stray-description" aria-label={t(taskFoldersMessages.strayLabel)}>
          <p className="stray-description-why">{t(taskFoldersMessages.strayWhy)}</p>
          <p className="stray-description-text">{task.description}</p>
          {editable && (
            <button type="button" className="button" onClick={() => void moveIn(task, props.path)}>
              {t(taskFoldersMessages.moveIn)}
            </button>
          )}
        </section>
      )}
      {over}
    </div>
  );
};

/** The task itself: its box, its title, edited where it is, its ⋯, the tasks above it and its day. */
const Head = (props: MainNoteTopProps & { readonly task: Task; readonly list: TaskListProps }) => {
  const { task, path, nameRef, list } = props;
  const { editing, folders } = list;
  const rowId = rowIdOf(list.place, task.id, undefined);
  const { openNotes } = useSaving();
  const pane = usePaneSelf();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const head = useRef<HTMLElement>(null);
  const title = useRef<TitleBoxHandle>(null);
  const onSetStatus = list.onSetStatus;
  const editable = onSetStatus !== undefined;
  const edited = editing.taskId === task.id;
  useLeaving(head, edited, () => void editing.finish());

  const edit = () => {
    if (edited) title.current?.focusAtEnd();
    else if (editable) editing.start(task);
    return editable;
  };
  const toText = () => {
    editing.end(task, false);
    openNotes.get(path)?.inPane(pane.id)?.focusAtStart();
  };
  const latest = useRef(edit);
  useEffect(() => {
    latest.current = edit;
  });
  // ↑ from the note's first row, and 改名: a main note is called as its task.
  useImperativeHandle(nameRef, () => ({ focusAtEnd: () => latest.current() }), []);
  useEffect(
    () => openNotes.addNameEditor(path, { inUse: pane.inUse, edit: () => void latest.current() }),
    [openNotes, path, pane],
  );

  const above = list.subtasks.above(task);
  return (
    <header ref={head} id={rowId} className="main-note-head" data-task-state={task.status}>
      <div className="main-note-line">
        <TaskCheck
          task={task}
          rowId={rowId}
          onSetStatus={onSetStatus && ((status) => onSetStatus(task, status))}
        />
        <h1 ref={heading} className="note-name">
          {edited ? (
            <>
              <TitleBox
                ref={title}
                task={task}
                readOnly={!editable}
                editing={editing}
                onEnd={toText}
                onDown={() => {
                  if (editing.keepTyped()) toText();
                }}
              />
              <Opened onOpened={() => title.current?.focusAtEnd()} />
            </>
          ) : editable ? (
            <button
              type="button"
              id={taskTitleId(rowId)}
              className="main-note-title"
              {...dragsFile(path)}
              title={t(tasksMessages.editTitle)}
              onClick={edit}
            >
              {taskName(task)}
            </button>
          ) : (
            <span className="main-note-title" {...dragsFile(path)}>
              {taskName(task)}
            </span>
          )}
        </h1>
        {onSetStatus !== undefined && (
          <TaskMenu
            task={task}
            onSetStatus={(status) => onSetStatus(task, status)}
            onMove={() => list.onMove(task)}
            onLink={() => folders.onLink(task)}
            onUnlink={() => folders.onUnlink(task)}
            onDelete={() => list.onDelete(task)}
          />
        )}
      </div>
      <div className="main-note-about">
        {above.length > 0 && <ParentsOf {...list} above={above} />}
        {task.status === "open" ? (
          <TaskDate
            task={task}
            rowId={rowId}
            today={list.today}
            beforeChange={() => editing.finishFor(task, undefined)}
          />
        ) : (
          <FinishedDay task={task} today={list.today} />
        )}
      </div>
    </header>
  );
};
