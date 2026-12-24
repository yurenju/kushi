import { type KeyboardEvent, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, tasksOn } from "@kushi/core/core/tasks/index.ts";
import { PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { TaskGroup } from "./task-group.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";

/**
 * The tasks of `day` (DailyTasks in docs/design-system.md), between the
 * name of its daily note and the text: `tasksOn`, in the rows of the task
 * page, then a row that adds one to that day. None of it is in the note.
 */
export const DailyTasks = (props: { readonly day: Day; readonly clock: Clock }) => {
  const { day } = props;
  const { listed, rows, sheet } = useTaskList(props.clock);
  return (
    <div className="daily-tasks">
      <TaskGroup
        name="任務"
        tasks={tasksOn(listed.file, day, listed.today)}
        {...rows}
        listDay={day}
      >
        <AddToDay day={day} />
      </TaskGroup>
      {sheet}
    </div>
  );
};

/** The last row: a title typed here is a task of the day, Enter after Enter. While tasks cannot be changed, why. */
const AddToDay = (props: { readonly day: Day }) => {
  const store = useTaskStore();
  const { off } = useTasks();
  const [title, setTitle] = useState("");
  const { isInputMethodKey, compositionProps } = useComposition();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || isInputMethodKey(event)) return;
    event.preventDefault();
    if (store.add(title, props.day) !== undefined) setTitle("");
  };
  // While the file is still being read, a task can be added: it waits for it.
  if (off !== undefined && off._tag !== "NotRead") {
    return <TasksOffNotice off={off} onRetry={() => void store.read()} />;
  }
  return (
    <label className="daily-task-input">
      <PlusIcon />
      <input
        type="text"
        aria-label="新增任務"
        placeholder="新增任務"
        autoComplete="off"
        enterKeyHint="done"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        {...compositionProps}
        onKeyDown={onKeyDown}
      />
    </label>
  );
};
