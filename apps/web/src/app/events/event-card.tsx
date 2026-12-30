import { type ReactNode, type RefObject, type ToggleEvent, useEffect, useId, useRef } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { CalendarIcon, CloseIcon, DescriptionIcon, OpenOutsideIcon, PinIcon } from "../icons.tsx";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import { eventTitle, eventWhen } from "./event-text.ts";
import { eventsMessages } from "./events.messages.ts";
import { placeBeside } from "./place-beside.ts";
import type { DayEvent } from "./use-events.ts";

/** On a card that has its place; until then it is not seen (events.css). */
const PLACED = "data-placed";

/** Puts the open card beside its event: it has its size only now. */
const putBeside = (card: HTMLElement, event: HTMLElement): void => {
  const { left, top } = placeBeside(event.getBoundingClientRect(), card.getBoundingClientRect(), {
    width: innerWidth,
    height: innerHeight,
  });
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
  card.setAttribute(PLACED, "");
};

/**
 * The card of an event (EventCard in docs/design-system.md): all that is
 * known of it, only to be read. Beside the event, in a popover, or in a
 * Bottom Sheet in the phone layout. Spread `buttonProps` on the event's
 * button, with `button` as its ref, and render `card` after it.
 */
export const useEventCard = (shown: DayEvent, today: Day) => {
  const popoverId = useId();
  const { open, setOpen, close, popover, popoverRef } = usePopover();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  const closeButton = useRef<HTMLButtonElement>(null);
  const label = eventTitle(shown.event);
  useEffect(() => {
    if (!open) return undefined;
    const place = () => {
      if (popover.current !== null && button.current !== null) {
        putBeside(popover.current, button.current);
      }
    };
    // Whatever scrolls: the page, a pane; but not the card itself, which stays.
    window.addEventListener("scroll", place, { capture: true, passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, { capture: true });
      window.removeEventListener("resize", place);
    };
  }, [open, popover, button]);
  const details = (onClose: () => void) => (
    <EventDetails shown={shown} today={today} closeButton={closeButton} onClose={onClose} />
  );
  const card: ReactNode = inSheet ? (
    sheetOpen && (
      <BottomSheet {...sheetProps} label={label} focusOn={() => closeButton.current}>
        {details}
      </BottomSheet>
    )
  ) : (
    <div
      id={popoverId}
      ref={popoverRef}
      popover="auto"
      role="dialog"
      aria-label={label}
      className="event-card"
      onBeforeToggle={(event: ToggleEvent) => {
        if (event.newState === "open") setOpen(true);
      }}
      onToggle={(event: ToggleEvent) => {
        const element = popover.current;
        if (event.newState === "open") {
          if (element !== null && button.current !== null) putBeside(element, button.current);
          closeButton.current?.focus({ preventScroll: true });
          return;
        }
        element?.removeAttribute(PLACED);
        setOpen(false);
        // Pressed outside on nothing that takes the focus, it would be nowhere.
        if (document.activeElement === document.body) {
          button.current?.focus({ preventScroll: true });
        }
      }}
    >
      {open && details(close)}
    </div>
  );
  return {
    button,
    buttonProps: inSheet
      ? sheetButtonProps
      : ({
          "aria-haspopup": "dialog",
          "aria-expanded": open,
          commandfor: popoverId,
          command: "toggle-popover",
        } as const),
    card,
  } as const;
};

const Field = (props: {
  readonly icon: ReactNode;
  readonly name: string;
  readonly children: ReactNode;
}) => (
  <div>
    <dt>
      {props.icon}
      <span className="visually-hidden">{props.name}</span>
    </dt>
    <dd>{props.children}</dd>
  </div>
);

/** What is in the card; a field it does not have is not there. */
const EventDetails = (props: {
  readonly shown: DayEvent;
  readonly today: Day;
  readonly closeButton: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
}) => {
  const { event, calendar } = props.shown;
  return (
    <div className="event-details">
      <div className="event-details-scroll">
        <h2>{eventTitle(event)}</h2>
        <p className="event-details-when">{eventWhen(event.when, props.today)}</p>
        <dl>
          {event.location !== undefined && (
            <Field icon={<PinIcon />} name={t(eventsMessages.location)}>
              {event.location}
            </Field>
          )}
          {event.description !== undefined && (
            <Field icon={<DescriptionIcon />} name={t(eventsMessages.description)}>
              {event.description}
            </Field>
          )}
          <Field icon={<CalendarIcon />} name={t(eventsMessages.calendar)}>
            <span className="event-details-color" />
            {calendar.name}
          </Field>
        </dl>
      </div>
      {event.link !== undefined && (
        <a href={event.link} target="_blank" rel="noopener noreferrer">
          {t(eventsMessages.openInGoogle)}
          <OpenOutsideIcon />
        </a>
      )}
      {/* Last, so that a screen reader comes to what the card says first; drawn in the corner. */}
      <button
        ref={props.closeButton}
        type="button"
        className="top-bar-button event-details-close"
        aria-label={t(commonMessages.close)}
        title={t(commonMessages.close)}
        onClick={props.onClose}
      >
        <CloseIcon />
      </button>
    </div>
  );
};
