import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { CalendarIcon, PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { DayButton } from "./day-choice.tsx";
import { useTagSuggestions } from "./tag-suggestions.tsx";
import type { TaskDraft } from "./new-task.tsx";
import { dayLabel } from "../days/day-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * The box a new task is typed into: Enter adds it and empties the box, which
 * keeps the focus for the next one. A blank title adds nothing. A day can be
 * chosen before that, for the one task.
 */
export const TaskInput = (props: {
  readonly today: Day;
  /** What it says while it is empty. */
  readonly hint: string;
  readonly draft: TaskDraft;
  readonly onDraft: (draft: TaskDraft) => void;
  /** Adds the draft and empties it; when it cannot be added, what is typed stays. */
  readonly onAdd: () => void;
  /** Whether it has the focus as it appears. */
  readonly takesFocus: boolean;
}) => {
  const { draft, onDraft, takesFocus } = props;
  const { title, day } = draft;
  const input = useRef<HTMLInputElement>(null);
  const { isInputMethodKey, compositionProps } = useComposition();
  const tags = useTagSuggestions(input);
  const onKeyDown = (event: KeyboardEvent) => {
    if (tags.onKey(event)) return;
    if (event.key !== "Enter" || isInputMethodKey(event)) return;
    event.preventDefault();
    props.onAdd();
  };
  useLayoutEffect(() => {
    if (takesFocus) input.current?.focus();
  }, [takesFocus]);
  const dayText = day === null ? t(tasksMessages.setDate) : dayLabel(day, props.today, "open");
  return (
    <div className="task-input">
      <PlusIcon />
      <input
        ref={input}
        type="text"
        aria-label={t(tasksMessages.addTask)}
        placeholder={props.hint}
        autoComplete="off"
        data-1p-ignore
        enterKeyHint="done"
        value={title}
        onChange={(event) => onDraft({ ...draft, title: event.target.value })}
        {...tags.boxProps}
        {...compositionProps}
        onKeyDown={onKeyDown}
      />
      {tags.list}
      <DayButton
        className="task-input-date"
        label={day === null ? dayText : t(tasksMessages.draftDate, { day: dayText })}
        today={props.today}
        day={day}
        onChoose={(chosen) => {
          onDraft({ ...draft, day: chosen });
          // What comes next is the title, or its Enter.
          input.current?.focus();
        }}
      >
        <CalendarIcon />
        {dayText}
      </DayButton>
    </div>
  );
};
