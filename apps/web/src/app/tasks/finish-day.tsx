/** The day a task was done or cancelled on (完成日期): how it is said, and the choices of another. */
import { useId, useState } from "react";
import {
  type Day,
  type FinishDay,
  finishDays,
  finishedDay,
  type Task,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { dateLabel, monthAndDay } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { DayMenu, DayMenuButton } from "./day-choice.tsx";
import { DateField } from "./day-field.tsx";
import { tasksMessages } from "./tasks.messages.ts";

const NAMES: Readonly<Record<FinishDay["name"], Message>> = {
  today: daysMessages.today,
  yesterday: tasksMessages.yesterday,
  planned: tasksMessages.plannedDay,
};

/** What the day of a finished task is called: 完成日期, or 取消日期. */
export const dateName = ({ status }: Task): Message =>
  status === "cancelled" ? tasksMessages.cancelledDate : tasksMessages.doneDate;

/** 「今天完成」, 「12/22 取消」. */
const finishedLabel = (task: Task, today: Day): string => {
  const day = finishedDay(task);
  const isCancelled = task.status === "cancelled";
  return day === today
    ? t(isCancelled ? tasksMessages.cancelledToday : tasksMessages.doneToday)
    : t(isCancelled ? tasksMessages.cancelledOn : tasksMessages.doneOn, {
        date: dateLabel(day, today),
      });
};

/** The day a task was done or cancelled, and which of the two. */
export const FinishedDay = (props: { readonly task: Task; readonly today: Day }) => (
  <time dateTime={finishedDay(props.task)}>{finishedLabel(props.task, props.today)}</time>
);

/** The accessible name of a button with that day on it. */
export const finishDayLabel = (task: Task, today: Day): string =>
  t(task.status === "cancelled" ? tasksMessages.cancelledDateOf : tasksMessages.doneDateOf, {
    day: finishedLabel(task, today),
    title: taskName(task),
  });

type FinishDayProps = {
  readonly task: Task;
  readonly today: Day;
  readonly onChoose: (day: Day) => void;
};

/** Any day up to today. */
const FinishDayField = (props: FinishDayProps & { readonly withCalendar: boolean }) => {
  const { task, today, withCalendar, onChoose } = props;
  const day = finishedDay(task);
  return (
    <DateField
      label={dateName(task)}
      action={tasksMessages.setFinishDay}
      to={today}
      // Given where it was tomorrow already, it may be one to come here.
      startsAt={day < today ? day : today}
      withCalendar={withCalendar}
      onChoose={onChoose}
    />
  );
};

/** `FinishedDay`, on a button that opens a menu of other days: 今天, 昨天, 排定那天 and 選日期…. */
export const FinishDayButton = (
  props: FinishDayProps & { readonly id: string; readonly className: string },
) => {
  const { task, today, onChoose, id, className } = props;
  return (
    <DayMenuButton
      id={id}
      className={className}
      label={finishDayLabel(task, today)}
      renderMenu={({ labelledBy, close }) => {
        const choose = (day: Day) => {
          onChoose(day);
          close();
        };
        return (
          <DayMenu
            name={{ labelledBy }}
            groups={[
              [
                ...finishDays(today, task.day).map(({ name, day }) => ({
                  label: t(NAMES[name]),
                  value: name === "planned" ? dateLabel(day, today) : monthAndDay(day),
                  run: () => choose(day),
                })),
                { label: t(tasksMessages.chooseDate) },
              ],
            ]}
            renderField={(withCalendar) => (
              <FinishDayField {...{ task, today, withCalendar }} onChoose={choose} />
            )}
          />
        );
      }}
    >
      <FinishedDay task={task} today={today} />
    </DayMenuButton>
  );
};

/**
 * The same choice in a task's Bottom Sheet, where an open task has its days
 * (`SheetDays`): the day it is on pressed, or beside the name of the row
 * when it is none of these.
 */
export const SheetFinishDays = (props: FinishDayProps) => {
  const { task, today, onChoose } = props;
  const [picking, setPicking] = useState<{ readonly withCalendar: boolean }>();
  const nameId = useId();
  const now = finishedDay(task);
  const days = finishDays(today, task.day);
  return (
    <div className="finish-days">
      <p className="finish-days-name">
        <span id={nameId}>{t(dateName(task))}</span>
        {days.every(({ day }) => day !== now) && (
          <time dateTime={now}>{dateLabel(now, today)}</time>
        )}
      </p>
      <div role="group" aria-labelledby={nameId} className="day-chips">
        {days.map(({ name, day }) => (
          <button
            key={name}
            type="button"
            className="day-chip"
            aria-pressed={day === now}
            onClick={() => onChoose(day)}
          >
            {name === "planned"
              ? t(tasksMessages.plannedDayOn, { date: dateLabel(day, today) })
              : t(NAMES[name])}
          </button>
        ))}
        <button
          type="button"
          className="day-chip"
          aria-expanded={picking !== undefined}
          onClick={(event) => {
            // A click made by a key counts no presses.
            const withCalendar = event.detail > 0;
            setPicking(picking === undefined ? { withCalendar } : undefined);
          }}
        >
          {t(tasksMessages.chooseDate)}
        </button>
      </div>
      {picking !== undefined && <FinishDayField {...props} withCalendar={picking.withCalendar} />}
    </div>
  );
};
