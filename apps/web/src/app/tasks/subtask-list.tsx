import { useId, useState } from "react";
import type { Task } from "@kushi/core/core/tasks/index.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { AddRow } from "./add-row.tsx";
import { FinishedDay } from "./finished-tasks.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";

/** What the subtasks of one task are shown with: `task`, whose they are, and the list they are all in. */
type SubtasksOf = TaskListProps & {
  readonly task: Task;
  /** The ID of the task the list is of, at the top. */
  readonly within: string;
};

/**
 * The subtasks (子任務) of `task` and all below them (SubtaskList in
 * docs/design-system.md), and a row that adds one, wherever the task is
 * shown. Each is a row as in any other list of tasks.
 */
export const SubtaskList = (
  props: SubtasksOf & {
    /** Esc in the row that adds one. */
    readonly onEscape?: () => void;
  },
) => {
  const { onEscape, listDay: _day, ...shown } = props;
  const { task } = props;
  const store = useTaskStore();
  const add = (title: string) => store.add(title, null, { parent: task.id }) !== undefined;
  return (
    <div className="subtasks">
      <OpenSubtasks {...shown} />
      {shown.onSetStatus !== undefined && (
        <AddRow label="新增子任務" onAdd={add} onEscape={onEscape} />
      )}
      <FinishedSubtasks {...shown} />
    </div>
  );
};

/** Whether a subtask is finished, and was before this page was opened: one just finished stays where it is. */
const isPutAway = ({ id, status }: Task, { inPlace }: TaskListProps): boolean =>
  status !== "open" && !inPlace.has(id);

/** Those right under the task, each with its own under it. */
const OpenSubtasks = (props: SubtasksOf) => {
  const { task, ...shown } = props;
  const rows = shown.subtasks.under(task).filter((one) => !isPutAway(one, shown));
  if (rows.length === 0) return null;
  return (
    <ul aria-label={`「${task.title}」的子任務`}>
      {rows.map((one) => (
        <TaskRow key={one.id} task={one} {...shown} below={<Below task={one} {...shown} />} />
      ))}
    </ul>
  );
};

/** What is under a subtask's row, unless it is folded. */
const Below = (props: SubtasksOf) => (
  <>
    <OpenSubtasks {...props} />
    <FinishedSubtasks {...props} />
  </>
);

/** 已完成 N, at the end: the finished ones right under the task, closed until it is opened. */
const FinishedSubtasks = (props: SubtasksOf) => {
  const { task, ...shown } = props;
  const [open, setOpen] = useState(false);
  const listId = useId();
  const rows = shown.subtasks.under(task).filter((one) => isPutAway(one, shown));
  if (rows.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className="finished-tasks-toggle finished-subtasks-toggle"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
      >
        <ChevronRightIcon />
        已完成 {rows.length}
      </button>
      {open && (
        <ul id={listId} aria-label={`「${task.title}」已完成的子任務`}>
          {rows.map((one) => (
            <TaskRow
              key={one.id}
              task={one}
              {...shown}
              insteadOfDate={<FinishedDay task={one} today={shown.today} />}
              below={<Below task={one} {...shown} />}
            />
          ))}
        </ul>
      )}
    </>
  );
};
