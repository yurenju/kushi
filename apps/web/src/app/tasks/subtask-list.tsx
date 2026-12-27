import { useId, useState } from "react";
import { type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { AddRow } from "./add-row.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import type { TaskPlace } from "./task-focus.ts";
import { useRowToComeBackTo } from "./row-left.ts";
import { useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

const newSubtaskBoxId = (place: TaskPlace, id: string): string => `${place}new-subtask-${id}`;

/** Has the box in `place` a new subtask of the task `id` is typed into go on from what is in it. */
export const focusNewSubtask = (place: TaskPlace, id: string): void => {
  const box = document.getElementById(newSubtaskBoxId(place, id));
  if (!(box instanceof HTMLInputElement)) return;
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
};

/** What the subtasks of one task are shown with: `task`, whose they are, and the list they are all in. */
type SubtasksOf = TaskListProps & {
  readonly task: Task;
  /** The ID of the task the list is of, at the top. */
  readonly within: string;
  /** Whether `task` is among the finished ones at the end, or under one: all of its own are under it there. */
  readonly underFinished?: boolean;
};

/**
 * The subtasks (子任務) of `task` and all below them (SubtaskList in
 * docs/design-system.md), and a row that adds one, wherever the task is
 * shown. Each is a row as in any other list of tasks. For one of the tasks
 * in a list, opened there, it is a part of that list, which has the finished
 * ones of all of it at its end.
 */
export const SubtaskList = (
  props: Omit<SubtasksOf, "onGoTo"> & {
    /** Esc in the row that adds one. */
    readonly onEscape?: () => void;
  },
) => {
  // Whatever day or tag the list around it is of, these are of any.
  const { onEscape, listDay: _day, tag: _tag, ...rest } = props;
  const { task, editing, within } = props;
  const shown: SubtasksOf = {
    ...rest,
    // The nearest, opened in its place in the list.
    onGoTo: (above) => {
      const nearest = above.at(-1);
      if (nearest !== undefined) editing.start(nearest, within);
    },
  };
  const store = useTaskStore();
  const { newSubtasks } = store;
  const add = (title: string) => store.add(title, null, { parent: task.id }) !== undefined;
  return (
    <div className="subtasks">
      <Subtasks {...shown} />
      {shown.onSetStatus !== undefined && (
        <AddRow
          key={task.id}
          label={t(tasksMessages.addSubtask)}
          startsWith={newSubtasks.get(task.id)}
          onType={(title) => newSubtasks.set(task.id, title)}
          onAdd={add}
          boxId={newSubtaskBoxId(props.place, task.id)}
          onFocus={() => {
            // Another may be the one edited, in a row under this.
            if (editing.taskId === task.id) editing.onFocus("newSubtask");
          }}
          onEscape={onEscape}
        />
      )}
      {task.id === shown.within && <FinishedSubtasks {...shown} />}
    </div>
  );
};

/** Whether a subtask is finished, and was before this page was opened: one just finished stays where it is. */
const isPutAway = ({ id, status }: Task, { inPlace }: TaskListProps): boolean =>
  status !== "open" && !inPlace.has(id);

/** The subtasks that have their rows right under `task`. */
const rowsUnder = (task: Task, shown: Omit<SubtasksOf, "task">): readonly Task[] =>
  shown.subtasks
    .under(task)
    .filter((one) => shown.underFinished === true || !isPutAway(one, shown));

/** Of all below `task`, the topmost finished one of each branch. */
const finishedBelow = (task: Task, shown: TaskListProps): readonly Task[] =>
  shown.subtasks
    .under(task)
    .flatMap((one) => (isPutAway(one, shown) ? [one] : finishedBelow(one, shown)));

/** Those right under the task, each with its own under it. */
const Subtasks = (props: SubtasksOf) => {
  const { task, ...shown } = props;
  const rows = rowsUnder(task, shown);
  if (rows.length === 0) return null;
  return (
    <ul aria-label={t(tasksMessages.subtasksOf, { title: taskName(task) })}>
      {rows.map((one) => (
        <SubtaskRow key={one.id} {...shown} task={one} />
      ))}
    </ul>
  );
};

/** One subtask, its own under it unless it is folded. */
const SubtaskRow = (props: SubtasksOf & { readonly saysParents?: boolean }) => {
  const { saysParents = false, ...shown } = props;
  const { task } = shown;
  return (
    <TaskRow
      {...shown}
      saysParents={saysParents}
      below={rowsUnder(task, shown).length > 0 ? <Subtasks {...shown} /> : undefined}
    />
  );
};

/**
 * 已完成 N, at the end: the finished ones of every level, closed until it is
 * opened. It stays open while one in there is edited.
 */
const FinishedSubtasks = (props: SubtasksOf) => {
  const { task, ...shown } = props;
  const { subtasks, editing } = shown;
  const rows = finishedBelow(task, shown);
  const has = (taskId: string | undefined) =>
    taskId !== undefined &&
    rows.some((row) => [row, ...subtasks.below(row)].some(({ id }) => id === taskId));
  const isEdited = has(editing.taskId);
  // Edited already as it comes: back from the other layout. Or back from the page of one in there.
  const comeBackTo = useRowToComeBackTo();
  const [opened, setOpened] = useState(isEdited || has(comeBackTo));
  const open = opened || isEdited;
  const listId = useId();
  if (rows.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className="finished-tasks-toggle finished-subtasks-toggle"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpened(!open)}
      >
        <ChevronRightIcon />
        {t(tasksMessages.finishedSubtasks, { count: rows.length })}
      </button>
      {open && (
        <ul id={listId} aria-label={t(tasksMessages.finishedSubtasksOf, { title: taskName(task) })}>
          {rows.map((one) => (
            <SubtaskRow
              key={one.id}
              {...shown}
              task={one}
              underFinished
              saysParents={one.parent !== task.id}
            />
          ))}
        </ul>
      )}
    </>
  );
};
