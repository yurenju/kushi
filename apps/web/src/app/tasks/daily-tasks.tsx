import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, tasksOn } from "@kushi/core/core/tasks/index.ts";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { AddRow } from "./add-row.tsx";
import { TaskGroup } from "./task-group.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * The tasks of `day` (DailyTasks in docs/design-system.md), between the
 * name of its daily note and the text: `tasksOn`, in the rows of the task
 * page, then a row that adds one to that day. None of it is in the note.
 */
export const DailyTasks = (props: { readonly day: Day; readonly clock: Clock }) => {
  const { day } = props;
  const { listed, rows, over } = useTaskList(props.clock);
  const opening = useOpening();
  return (
    <div className="daily-tasks">
      <TaskGroup
        name={t(tasksMessages.title)}
        tasks={tasksOn(listed.file, day, listed.today)}
        {...rows}
        listDay={day}
        // To the topmost, open on the task page.
        onGoTo={([top]) => opening.open(taskPageAt(top?.id))}
      >
        <AddToDay day={day} />
      </TaskGroup>
      {over}
    </div>
  );
};

/** The last row: a title typed here is a task of the day. While tasks cannot be changed, why. */
const AddToDay = (props: { readonly day: Day }) => {
  const store = useTaskStore();
  const { off } = useTasks();
  // While the file is still being read, a task can be added: it waits for it.
  if (off !== undefined && off._tag !== "NotRead") {
    return <TasksOffNotice off={off} onRetry={() => void store.read()} />;
  }
  return (
    <AddRow
      label={t(tasksMessages.addTask)}
      startsWith={store.newTasks.get(props.day)}
      onType={(title) => store.newTasks.set(props.day, title)}
      onAdd={(title) => store.add(title, props.day) !== undefined}
    />
  );
};
