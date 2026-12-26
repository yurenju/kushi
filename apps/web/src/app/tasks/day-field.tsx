import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { tryCatch } from "@kushi/core/lib/result/index.ts";
import { onTouchScreen } from "../shell/touch-screen.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What a date field needs, whatever its day is for. */
type DateFieldProps = {
  /** Whether to open the browser's calendar too, as a click asks for. */
  readonly withCalendar: boolean;
  readonly onChoose: (day: Day) => void;
};

/** Any day from today on, for a task to be on. */
export const DayField = (
  props: DateFieldProps & {
    readonly today: Day;
    /** The day to start from; one gone by, or none, starts from today. */
    readonly day: Day | null;
  },
) => {
  const { today, day, ...rest } = props;
  return (
    <DateField
      {...rest}
      label={tasksMessages.dateField}
      action={tasksMessages.setThisDay}
      from={today}
      // Without it the year takes six digits.
      to="9999-12-31"
      startsAt={day !== null && day > today ? day : today}
    />
  );
};

/**
 * Any day in a range, in the browser's own date field, focused as it
 * appears. A day picked in its calendar is chosen at once. One typed is not,
 * as half a date can be a date already (「1/3」 on the way to 「1/30」): it
 * waits for Enter or the button, as does one on a touch screen, where the
 * system's wheels change the day at every turn.
 */
export const DateField = (
  props: DateFieldProps & {
    /** What the field is called. */
    readonly label: Message;
    /** What the button beside it says. */
    readonly action: Message;
    /** The first day that can be chosen; any when left out. */
    readonly from?: Day;
    /** The last one. */
    readonly to: Day;
    readonly startsAt: Day;
  },
) => {
  const { withCalendar, onChoose } = props;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const typed = useRef(false);

  useLayoutEffect(() => {
    input.current?.focus();
    if (!withCalendar) return;
    // Refused when the click is too long ago: the field itself opens it as well.
    tryCatch(
      () => input.current?.showPicker(),
      () => undefined,
    );
  }, [withCalendar]);

  const choose = () => {
    const field = input.current;
    if (field !== null && field.value !== "" && field.reportValidity()) onChoose(field.value);
  };
  // The DOM's own `change`: React's also comes for each day passed on the
  // way through the calendar with the arrow keys.
  useEffect(() => {
    const field = input.current;
    const onChange = () => {
      if (!typed.current && !onTouchScreen() && field?.validity.valid === true) choose();
    };
    field?.addEventListener("change", onChange);
    return () => field?.removeEventListener("change", onChange);
  });

  return (
    <form
      className="day-field"
      onSubmit={(event) => {
        event.preventDefault();
        choose();
      }}
    >
      <label htmlFor={id}>{t(props.label)}</label>
      <input
        ref={input}
        id={id}
        className="text-field"
        type="date"
        required
        min={props.from}
        max={props.to}
        defaultValue={props.startsAt}
        onKeyDown={() => {
          typed.current = true;
        }}
      />
      <button type="submit" className="button">
        {t(props.action)}
      </button>
    </form>
  );
};
