import {
  createContext,
  type MouseEvent,
  type ToggleEvent,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
} from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { type Day, dayAway, fullDay } from "@kushi/core/core/tasks/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { BackIcon, CalendarIcon, ChevronRightIcon } from "../icons.tsx";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import { useToday } from "../tasks/use-today.ts";
import { Calendar, dayToFocus } from "./calendar.tsx";
import { DayLink, useOpenDay } from "./day-link.tsx";

type Control = "before" | "today" | "after" | "calendar";

/**
 * What of `DayNav` was used by key to go to another day, whose page has one
 * of its own: the focus goes to the same there, to go on from day to day.
 */
export type DayNavFocus = {
  readonly keep: (day: Day, on: Control) => void;
  /** What was kept, if it was for `day`; nothing is kept after. */
  readonly take: (day: Day) => Control | undefined;
};

export const createDayNavFocus = (): DayNavFocus => {
  let kept: { readonly day: Day; readonly on: Control } | undefined;
  return {
    keep: (day, on) => {
      kept = { day, on };
    },
    take: (day) => {
      const taken = kept;
      kept = undefined;
      return taken?.day === day ? taken.on : undefined;
    },
  };
};

/** Given by what stays from day to day (`_note.tsx`). */
export const DayNavFocusContext = createContext<DayNavFocus | undefined>(undefined);

/** Whether a click on a link opens it elsewhere, in a new tab, say. */
const opensElsewhere = (event: MouseEvent): boolean =>
  event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;

/**
 * Beside the name of a day (換日期, DayNav in docs/design-system.md): the day
 * before, today, the day after, and the calendar to choose any other from.
 */
export const DayNav = (props: { readonly day: Day; readonly clock: Clock }) => {
  const { day } = props;
  const today = useToday(props.clock);
  const focus = useContext(DayNavFocusContext) ?? panic("DayNav outside the pages of notes");
  const nav = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const on = focus.take(day);
    if (on === undefined) return;
    nav.current?.querySelector<HTMLElement>(`[data-control="${on}"]`)?.focus();
  }, [focus, day]);

  // `detail` does not tell for a link: in Firefox, a click made by a key counts one press.
  const isPressed = useRef(false);
  const opensByKey = (event: MouseEvent): boolean => {
    const byKey = !isPressed.current;
    isPressed.current = false;
    return byKey && !opensElsewhere(event);
  };
  const goingTo = (to: Day, on: Control, byKey: boolean) => {
    if (byKey && to !== day) focus.keep(to, on);
    // Kept for a day that did not open here, it is not for one opened later.
    else focus.take(to);
  };
  const neighbour = (on: "before" | "after") => {
    const to = dayAway(day, on === "before" ? -1 : 1);
    if (to === undefined) return null;
    return (
      <DayLink
        day={to}
        className="day-nav-button"
        aria-label={on === "before" ? "前一天" : "後一天"}
        title={fullDay(to)}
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
      aria-label="換日期"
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
        今天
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
        aria-label="選日期"
        data-control="calendar"
        {...(inSheet ? sheetButtonProps : popoverButtonProps)}
      >
        <CalendarIcon />
      </button>
      {inSheet ? (
        sheetOpen && (
          <BottomSheet
            {...sheetProps}
            label="選日期"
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
          aria-label="選日期"
          className="menu calendar-popover"
          onBeforeToggle={(event: ToggleEvent) => {
            if (event.newState === "open") setOpen(true);
          }}
          onToggle={(event: ToggleEvent) => {
            if (event.newState === "open") {
              dayToFocus(popover.current)?.focus();
              return;
            }
            setOpen(false);
            // Pressed outside on nothing that takes the focus, it would be nowhere.
            if (document.activeElement === document.body) button.current?.focus();
          }}
        >
          {open && calendar(close)}
        </div>
      )}
    </>
  );
};
