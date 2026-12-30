import { type ReactNode, useId } from "react";
import type { Day, Task } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { weekdayAndDate, weekdayShort } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { EventList } from "../events/event-row.tsx";
import type { DayEvent } from "../events/use-events.ts";
import { DayLink } from "../vault/day-link.tsx";
import { AddRow } from "./add-row.tsx";
import { takesTasks } from "./task-drag.tsx";
import { type TaskListProps, TaskRow } from "./task-row.tsx";
import { useTaskStore } from "./task-store.ts";
import { tasksMessages } from "./tasks.messages.ts";
import "../styles/task-week.css";

/**
 * A day of 一週, or the one chosen in 一個月: its name, which opens its daily
 * note unless something beside it does (`opener`), its events, its tasks, and
 * a row that adds one to it.
 */
export const DayTasks = (props: {
  readonly day: Day;
  readonly events: readonly DayEvent[];
  readonly tasks: readonly Task[];
  readonly list: TaskListProps;
  /** Whether tasks can be added. */
  readonly adds: boolean;
  /** What opens the day, at the end of the line with its name, in place of the name. */
  readonly opener?: ReactNode;
}) => {
  const { day, tasks, list, opener } = props;
  const { today } = list;
  const store = useTaskStore();
  const id = useId();
  const name = weekdayAndDate(day, today);
  return (
    <section
      className="week-day"
      data-when={day < today ? "past" : day === today ? "today" : undefined}
      aria-labelledby={id}
      {...takesTasks(day)}
    >
      <h2 id={id} className="week-day-name">
        {opener === undefined ? (
          <DayLink day={day} className="week-day-link" aria-label={name}>
            {/* The first in columns, where there is no room for the second. */}
            <span className="week-day-short">
              <span className="week-day-weekday">{weekdayShort(day)}</span>
              <span className="week-day-number">{Number(day.slice(-2))}</span>
            </span>
            <span className="week-day-long">{name}</span>
          </DayLink>
        ) : (
          name
        )}
        {day === today && <span className="week-day-today">{t(daysMessages.today)}</span>}
      </h2>
      {opener}
      <EventList events={props.events} today={today} />
      {tasks.length > 0 && (
        <ul>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} {...list} listDay={day} />
          ))}
        </ul>
      )}
      {props.adds && (
        <AddRow
          key={day}
          label={t(tasksMessages.addTask)}
          startsWith={store.newTasks.get(day)}
          onType={(title) => store.newTasks.set(day, title)}
          onAdd={(title) => store.add(title, day) !== undefined}
        />
      )}
    </section>
  );
};
