import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, daysOfWeek, tasksOn, weekStart } from "@kushi/core/core/tasks/index.ts";
import { EventList } from "../events/event-row.tsx";
import { eventsMessages } from "../events/events.messages.ts";
import { EventsEnded } from "../events/events-ended.tsx";
import { useEvents } from "../events/use-events.ts";
import { taskPageAt, useOpening } from "../panes/panes.tsx";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { AddRow } from "./add-row.tsx";
import { focusAndShow } from "../shell/page-focus.ts";
import { rowIdOf, taskCheckId, type TaskPlace } from "./task-focus.ts";
import { TaskGroup } from "./task-group.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * The events and the tasks of `day` (DailyTasks in docs/design-system.md),
 * between the name of its daily note and the text: its events, if any, then
 * `tasksOn`, in the rows of the task page, then a row that adds one to that
 * day. None of it is in the note.
 */
export const DailyTasks = (props: { readonly day: Day; readonly clock: Clock }) => {
  const { day } = props;
  const { listed, rows, over } = useTaskList(props.clock);
  const opening = useOpening();
  // All of its week, so that turning to the next day has its events at once.
  const week = daysOfWeek(weekStart(day, useSettingsShown().weekStartsOn));
  const events = useEvents(week[0] ?? day, week.at(-1) ?? day)(day);
  return (
    <div className="daily-tasks">
      <EventsEnded first={day} last={day} today={listed.today} />
      {events.length > 0 && (
        <section className="event-group" aria-label={t(eventsMessages.title)}>
          <header className="task-group-head">
            <h2 className="task-group-name">{t(eventsMessages.title)}</h2>
          </header>
          <EventList events={events} today={listed.today} />
        </section>
      )}
      <TaskGroup
        name={t(tasksMessages.title)}
        tasks={tasksOn(listed.file, day, listed.today)}
        {...rows}
        listDay={day}
        // To the topmost, open on the task page.
        onGoTo={([top]) => opening.open(taskPageAt(top?.id))}
      >
        <AddToDay day={day} today={listed.today} place={rows.place} />
      </TaskGroup>
      {over}
    </div>
  );
};

/** The last row: a title typed here is a task of the day. While tasks cannot be changed, why. */
const AddToDay = (props: { readonly day: Day; readonly today: Day; readonly place: TaskPlace }) => {
  const { day, today, place } = props;
  const store = useTaskStore();
  const { off } = useTasks();
  // While the file is still being read, a task can be added: it waits for it.
  if (off !== undefined && off._tag !== "NotRead") {
    return <TasksOffNotice off={off} onRetry={() => void store.read()} />;
  }
  return (
    <AddRow
      label={t(tasksMessages.addTask)}
      startsWith={store.newTasks.get(day)}
      onType={(title) => store.newTasks.set(day, title)}
      onAdd={(title) => store.add(title, day) !== undefined}
      fills={{
        day,
        today,
        onGoTo: ({ id }) => {
          const box = document.getElementById(taskCheckId(rowIdOf(place, id, undefined)));
          if (box !== null) focusAndShow(box, true);
        },
      }}
    />
  );
};
