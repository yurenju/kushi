import { type MouseEvent, type ToggleEvent, useId, useLayoutEffect, useRef } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, dayAway } from "@kushi/core/core/tasks/index.ts";
import { BackIcon, CalendarIcon, ChevronRightIcon } from "../icons.tsx";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import { useToday } from "../tasks/use-today.ts";
import { Calendar, dayToFocus } from "./calendar.tsx";
import { DayLink, useOpenDay } from "./day-link.tsx";
import { t } from "../../lib/i18n/index.ts";
import { dateInFull } from "../days/day-text.ts";
import { daysMessages } from "../days/days.messages.ts";
import { dailyNotesMessages } from "./daily-notes.messages.ts";

type Control = "before" | "today" | "after" | "calendar";

/** Whether a click on a link opens it elsewhere, in a new tab, say. */
const opensElsewhere = (event: MouseEvent): boolean =>
  event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

/**
 * Beside the name of a day (換日期, DayNav in docs/design-system.md): the day
 * before, today, the day after, and the calendar to choose any other from. It
 * stays as it is from day to day (`NoteHead`).
 */
export const DayNav = (props: { readonly day: Day; readonly clock: Clock }) => {
  const { day } = props;
  const today = useToday(props.clock);
  const nav = useRef<HTMLElement>(null);
  /** What was used by key to go to another day: it has the focus there too, to go on from day to day. */
  const usedByKey = useRef<{ readonly to: Day; readonly on: Control } | undefined>(undefined);
  useLayoutEffect(() => {
    const used = usedByKey.current;
    usedByKey.current = undefined;
    if (used?.to === day) {
      nav.current?.querySelector<HTMLElement>(`[data-control="${used.on}"]`)?.focus();
      return;
    }
    // However else the day came, the focus is for its page: its heading, or its text.
    const { activeElement } = document;
    if (activeElement instanceof HTMLElement && nav.current?.contains(activeElement) === true) {
      activeElement.blur();
    }
  }, [day]);

  // `detail` does not tell for a link: in Firefox, a click made by a key counts one press.
  const isPressed = useRef(false);
  const opensByKey = (event: MouseEvent): boolean => {
    const byKey = !isPressed.current;
    isPressed.current = false;
    return byKey && !opensElsewhere(event);
  };
  const goingTo = (to: Day, on: Control, byKey: boolean) => {
    usedByKey.current = byKey && to !== day ? { to, on } : undefined;
  };
  const neighbour = (on: "before" | "after") => {
    const to = dayAway(day, on === "before" ? -1 : 1);
    if (to === undefined) return null;
    return (
      <DayLink
        day={to}
        className="day-nav-button"
        aria-label={t(
          on === "before" ? dailyNotesMessages.previousDay : dailyNotesMessages.nextDay,
        )}
        title={dateInFull(to)}
        data-control={on}
        onClick={(event) => goingTo(to, on, opensByKey(event))}
      >
        {on === "before" ? <BackIcon /> : <ChevronRightIcon />}
      </DayLink>
    );
  };

  return (
    <nav
      ref={nav}
      className="day-nav"
      aria-label={t(dailyNotesMessages.changeDay)}
      onPointerDown={() => {
        isPressed.current = true;
      }}
      onKeyDown={() => {
        isPressed.current = false;
      }}
    >
      {neighbour("before")}
      <DayLink
        day={today}
        className="day-nav-today"
        data-control="today"
        onClick={(event) => goingTo(today, "today", opensByKey(event))}
      >
        {t(daysMessages.today)}
      </DayLink>
      {neighbour("after")}
      <CalendarButton
        day={day}
        today={today}
        onGoing={(to, byKey) => goingTo(to, "calendar", byKey)}
      />
    </nav>
  );
};

/** The button that opens the calendar, in a popover, or a Bottom Sheet in the phone layout. */
const CalendarButton = (props: {
  readonly day: Day;
  readonly today: Day;
  /** Told of a day about to open. */
  readonly onGoing: (day: Day, byKey: boolean) => void;
}) => {
  const { day, today } = props;
  const popoverId = useId();
  const openDay = useOpenDay();
  const { open, setOpen, close, popover, popoverRef } = usePopover();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  /** The day it was opened on. */
  const openedOn = useRef(day);
  // Another day opened under it, by going back, say.
  useLayoutEffect(() => {
    if (openedOn.current !== day) close();
  }, [day, close]);
  const calendar = (closeIt: () => void) => (
    <Calendar
      shown={day}
      today={today}
      onChoose={(chosen, byKey) => {
        // Closing gives the focus back to the button, so it comes first.
        closeIt();
        if (chosen === day) return;
        props.onGoing(chosen, byKey);
        openDay(chosen);
      }}
    />
  );
  const popoverButtonProps = {
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    commandfor: popoverId,
    command: "toggle-popover",
  } as const;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="day-nav-button"
        aria-label={t(dailyNotesMessages.chooseDate)}
        data-control="calendar"
        {...(inSheet ? sheetButtonProps : popoverButtonProps)}
      >
        <CalendarIcon />
      </button>
      {inSheet ? (
        sheetOpen && (
          <BottomSheet
            {...sheetProps}
            label={t(dailyNotesMessages.chooseDate)}
            focusOn={() => dayToFocus(document.querySelector("dialog[open] .calendar"))}
          >
            {calendar}
          </BottomSheet>
        )
      ) : (
        <div
          id={popoverId}
          ref={popoverRef}
          popover="auto"
          role="dialog"
          aria-label={t(dailyNotesMessages.chooseDate)}
          className="menu calendar-popover"
          onBeforeToggle={(event: ToggleEvent) => {
            if (event.newState !== "open") return;
            openedOn.current = day;
            setOpen(true);
          }}
          onToggle={(event: ToggleEvent) => {
            if (event.newState === "open") {
              dayToFocus(popover.current)?.focus();
              return;
            }
            setOpen(false);
            // Pressed outside on nothing that takes the focus, it would be nowhere.
            // This is told late: a day chosen may be there by now, the focus its own.
            if (openedOn.current === day && document.activeElement === document.body) {
              button.current?.focus();
            }
          }}
        >
          {open && calendar(close)}
        </div>
      )}
    </>
  );
};
