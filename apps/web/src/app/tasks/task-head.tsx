import type { ReactNode, Ref, RefObject } from "react";
import { openCount, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { SubtaskList } from "./subtask-list.tsx";
import { TaskCheck } from "./task-check.tsx";
import { TaskDate } from "./task-date.tsx";
import { TaskTagsLine } from "./task-tags-line.tsx";
import { rowIdOf } from "./task-focus.ts";
import { Opened, ParentsOf, type TaskListProps } from "./task-row.tsx";
import { taskTitleId, TitleBox, type TitleBoxHandle } from "./task-title.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * A task at the top of a page of its own, that of its main note (專案畫面 in
 * docs/design-system.md) or 任務內頁: its box, its title, edited where it is,
 * the tasks above it, its day and its tags. Its title is its name alone there.
 */
export const TaskHead = (props: {
  readonly ref?: Ref<HTMLElement>;
  readonly heading: RefObject<HTMLHeadingElement | null>;
  readonly title: Ref<TitleBoxHandle>;
  readonly task: Task;
  readonly list: TaskListProps;
  /** What the title has besides, while it is not edited. */
  readonly titleProps?: Readonly<Record<`data-${string}`, string>>;
  /** After the title: its ⋯, unless that is elsewhere. */
  readonly menu?: ReactNode;
  readonly onEdit: () => void;
  /** The box the title is typed into is there. */
  readonly onOpened: () => void;
  /** As `TitleBox` has them. */
  readonly onEnd: () => void;
  readonly onDown: () => void;
}) => {
  const { task, list, titleProps } = props;
  const { editing, onSetStatus } = list;
  const rowId = rowIdOf(list.place, task.id, undefined);
  const above = list.subtasks.above(task);
  const editable = onSetStatus !== undefined;
  return (
    <header ref={props.ref} id={rowId} className="main-note-head" data-task-state={task.status}>
      <div className="main-note-line">
        <TaskCheck
          task={task}
          rowId={rowId}
          onSetStatus={onSetStatus && ((status) => onSetStatus(task, status))}
        />
        <h1 ref={props.heading} className="note-name">
          {editing.taskId === task.id ? (
            <>
              <TitleBox
                ref={props.title}
                task={task}
                nameOnly
                readOnly={!editable}
                editing={editing}
                onEnd={props.onEnd}
                onDown={props.onDown}
              />
              <Opened onOpened={props.onOpened} />
            </>
          ) : editable ? (
            <button
              type="button"
              id={taskTitleId(rowId)}
              className="main-note-title"
              {...titleProps}
              title={t(tasksMessages.editTitle)}
              onClick={props.onEdit}
            >
              {taskName(task)}
            </button>
          ) : (
            <span className="main-note-title" {...titleProps}>
              {taskName(task)}
            </span>
          )}
        </h1>
        {props.menu}
      </div>
      <div className="main-note-about">
        {above.length > 0 && <ParentsOf {...list} of={task} above={above} />}
        <TaskDate
          task={task}
          rowId={rowId}
          today={list.today}
          beforeChange={() => editing.finishFor(task, undefined)}
        />
        <TaskTagsLine task={task} beforeOpen={() => editing.finishFor(task, undefined)} />
      </div>
    </header>
  );
};

/** Under it, the task's subtasks (子任務), with a heading while there are any. */
export const TaskSubtasks = (props: {
  readonly task: Task;
  readonly list: TaskListProps;
  /** Esc in the row that adds one. */
  readonly onEscape?: () => void;
}) => {
  const { task, list, onEscape } = props;
  const below = list.subtasks.below(task);
  return (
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
      <SubtaskList
        {...list}
        task={task}
        within={task.id}
        {...(onEscape === undefined ? {} : { onEscape })}
      />
    </section>
  );
};
