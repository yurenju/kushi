import { flushSync } from "react-dom";
import {
  type Day,
  finishedDay,
  type Task,
  type TaskEdit,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
import { focusAndShow } from "../shell/page-focus.ts";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import { SheetDays } from "./day-chips.tsx";
import { DayButton } from "./day-choice.tsx";
import {
  dateName,
  FinishDayButton,
  FinishedDay,
  finishDayLabel,
  SheetFinishDays,
} from "./finish-day.tsx";
import { besideRow, focusOnTasks } from "./task-focus.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import { dayLabel } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

const buttonIdOf = (rowId: string): string => `${rowId}-date`;

/** Whether `task` is planned for `day`, gone by, and still to do. */
export const isOverdueOn = (task: Task, day: Day | undefined, today: Day): boolean =>
  task.day !== null && task.day === day && task.status === "open" && day < today;

/** The day an open task is on, as `dayLabel` says it; nothing for a task on no day. */
export const TaskDay = (props: {
  readonly task: Task;
  readonly today: Day;
  /** Whether its day is over the list, which has only to say that it is overdue. */
  readonly overdueHere?: boolean;
}) => {
  const { today } = props;
  const { day } = props.task;
  if (day === null) return null;
  return (
    <time dateTime={day} data-overdue={day < today}>
      {props.overdueHere === true ? t(daysMessages.overdueThere) : dayLabel(day, today, "open")}
    </time>
  );
};

/**
 * The day a task is on (`TaskDay`), or, for a finished one, the day it was
 * done or cancelled on (`FinishedDay`): a button that opens the choice of
 * another, a Bottom Sheet in the phone layout. While tasks cannot be changed it is only text, and nothing for a
 * task on no day. In a list of one day (`listDay`), a task on it says its day
 * only to be changed: while the row is pointed at or has the keyboard's
 * focus, as ⋯ does.
 */
export const TaskDate = (props: {
  readonly task: Task;
  readonly rowId: string;
  readonly today: Day;
  readonly listDay?: Day | undefined;
  /** As in `TaskListProps`. */
  readonly saysOverdue?: boolean | undefined;
  /** What is to be done first as another day is chosen; the day stays when it gives false. */
  readonly beforeChange: () => boolean;
}) => {
  const { task, rowId, today } = props;
  const { day } = task;
  const isFinished = task.status !== "open";
  const store = useTaskStore();
  const { off } = useTasks();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  const overdueHere = props.saysOverdue === true && isOverdueOn(task, props.listDay, today);
  const isKnown = (isFinished ? finishedDay(task) : day) === props.listDay && !overdueHere;
  const className = [
    "task-date",
    ...(isFinished ? ["task-finished-day"] : []),
    ...(isKnown ? ["task-date-known"] : []),
  ].join(" ");
  const time = isFinished ? (
    <FinishedDay task={task} today={today} />
  ) : (
    day !== null && <TaskDay task={task} today={today} overdueHere={overdueHere} />
  );
  if (off !== undefined) return time && !isKnown && <span className={className}>{time}</span>;
  const change = (edit: TaskEdit) => {
    if (!props.beforeChange()) return;
    const beside = besideRow(rowId);
    // Drawn at once: in another group it is another button that takes the focus.
    flushSync(() => store.change(task.id, edit));
    const date = document.getElementById(buttonIdOf(rowId));
    // On another day now than the list's, its row is gone.
    if (date === null) focusOnTasks(beside);
    else focusAndShow(date);
  };
  const label =
    day === null
      ? t(tasksMessages.setDateOf, { title: taskName(task) })
      : t(tasksMessages.dateOf, { day: dayLabel(day, today, "open"), title: taskName(task) });
  if (inSheet) {
    return (
      <>
        <button
          ref={button}
          type="button"
          id={buttonIdOf(rowId)}
          className={className}
          aria-label={isFinished ? finishDayLabel(task, today) : label}
          {...sheetButtonProps}
        >
          {time || t(tasksMessages.setDate)}
        </button>
        {sheetOpen && (
          <BottomSheet
            {...sheetProps}
            label={t(isFinished ? dateName(task) : tasksMessages.setDate)}
            title={taskName(task)}
          >
            {(close) => {
              const choose = (edit: TaskEdit) => {
                close();
                change(edit);
              };
              return (
                <div className="task-sheet">
                  {isFinished ? (
                    <SheetFinishDays
                      task={task}
                      today={today}
                      onChoose={(finishedOn) => choose({ finishedOn })}
                    />
                  ) : (
                    <SheetDays
                      today={today}
                      day={day}
                      withNone
                      onChoose={(chosen) => choose({ day: chosen })}
                    />
                  )}
                </div>
              );
            }}
          </BottomSheet>
        )}
      </>
    );
  }
  if (isFinished) {
    return (
      <FinishDayButton
        id={buttonIdOf(rowId)}
        className={className}
        task={task}
        today={today}
        onChoose={(finishedOn) => change({ finishedOn })}
      />
    );
  }
  return (
    <DayButton
      id={buttonIdOf(rowId)}
      className={className}
      label={label}
      today={today}
      day={day}
      onChoose={(chosen) => change({ day: chosen })}
    >
      {time || t(tasksMessages.setDate)}
    </DayButton>
  );
};
