import { type ReactNode, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Day, Task, TaskStatus } from "@kushi/core/core/tasks/index.ts";
import { useLeaving } from "../shell/leaving.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { TaskCheck } from "./task-check.tsx";
import { TaskDate, TaskDay } from "./task-date.tsx";
import { TaskDescription, type TaskDescriptionHandle } from "./task-description.tsx";
import { TaskMenu } from "./task-menu.tsx";
import {
  DescriptionMark,
  TaskTitle,
  taskTitleId,
  TitleBox,
  type TitleBoxHandle,
} from "./task-title.tsx";
import type { TaskEditing } from "./use-task-editing.ts";

/** Gives a task another status. */
export type SetStatus = (task: Task, status: TaskStatus) => void;

/** What every task is shown with, whichever list it is in. */
export type TaskListProps = {
  readonly today: Day;
  /** The one day the list is of, when it is: a task on it need not say so. */
  readonly listDay?: Day;
  /** Absent while tasks cannot be changed. */
  readonly onSetStatus: SetStatus | undefined;
  readonly onDelete: (task: Task) => void;
  readonly editing: TaskEditing;
};

type TaskRowProps = TaskListProps & {
  readonly task: Task;
  /** What the row says in place of the task's day. */
  readonly insteadOfDate?: ReactNode;
};

/**
 * A task in a list: its box, its title, its day and its ⋯, each a component
 * of its own. A click on the title opens it in its place (`OpenTask`). In the phone layout the title, the day under it, opens the
 * task's sheet (`EditTaskSheet`), which has the rest.
 */
export const TaskRow = (props: TaskRowProps) => {
  const { task, today } = props;
  const onSetStatus = props.onSetStatus?.bind(undefined, task);
  const phone = usePhoneLayout();
  if (phone) {
    // Not 今天 again, under the group's name, nor a daily note's own day.
    const day =
      props.insteadOfDate ??
      (task.day !== null && task.day !== (props.listDay ?? today) && (
        <span className="task-date">
          <TaskDay task={task} today={today} />
        </span>
      ));
    return (
      <li className="task-row" data-task-state={task.status}>
        <TaskCheck task={task} onSetStatus={onSetStatus} />
        <button
          type="button"
          id={taskTitleId(task.id)}
          className="task-open"
          aria-haspopup="dialog"
          onClick={() => props.editing.start(task)}
        >
          <span className="task-title">
            {task.title}
            <DescriptionMark task={task} />
          </span>
          {day && <> {day}</>}
        </button>
      </li>
    );
  }
  return <WideRow {...props} />;
};

/** The row where there is room for all of it: open, its title and its description are edited there. */
const WideRow = (props: TaskRowProps) => {
  const { task, today, editing } = props;
  const editable = props.onSetStatus !== undefined;
  const onSetStatus = props.onSetStatus?.bind(undefined, task);
  const open = editing.editing === task.id;
  const row = useRef<HTMLLIElement>(null);
  const title = useRef<TitleBoxHandle>(null);
  const description = useRef<TaskDescriptionHandle>(null);
  useLeaving(row, open, () => void editing.finish());

  // As it opens: where it was typed in last, in the other layout it may be.
  const focusFirst = useEffectEvent(() => {
    if (editing.lastFocused() === "description") description.current?.focusAtEnd();
    else title.current?.focusAtEnd();
  });
  useLayoutEffect(() => {
    if (open) focusFirst();
  }, [open]);

  return (
    <li
      ref={row}
      className="task-row"
      data-task-state={task.status}
      data-expanded={open ? "" : undefined}
      onMouseDown={(event) => {
        // Between its parts there is nothing to press: what is typed in keeps the focus.
        if (open && event.target === event.currentTarget) event.preventDefault();
      }}
    >
      <TaskCheck task={task} onSetStatus={onSetStatus} />
      {open ? (
        <TitleBox
          ref={title}
          task={task}
          readOnly={!editable}
          tasks={editing}
          onDown={() => description.current?.focusAtStart()}
        />
      ) : (
        <TaskTitle task={task} editable={editable} onOpen={() => editing.start(task)} />
      )}
      {props.insteadOfDate ?? (
        <TaskDate task={task} today={today} listDay={props.listDay} beforeChange={editing.finish} />
      )}
      {onSetStatus !== undefined && (
        <TaskMenu task={task} onSetStatus={onSetStatus} onDelete={() => props.onDelete(task)} />
      )}
      {open && (
        <TaskDescription
          ref={description}
          startsWith={() => editing.typed()?.description ?? task.description}
          readOnly={!editable}
          onType={(typed) => editing.onType({ description: typed })}
          onFocus={() => editing.onFocus("description")}
          onUp={() => {
            title.current?.focusAtEnd();
            return true;
          }}
          onEscape={() => {
            if (editing.keepTyped()) editing.end(task, true);
          }}
          onOpenLink={() => void editing.keepTyped()}
        />
      )}
    </li>
  );
};
