import {
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  daysWithNotes,
  monthAway,
  monthOf,
  monthWeeks,
} from "@kushi/core/core/daily-notes/index.ts";
import { type Day, dayAway } from "@kushi/core/core/tasks/index.ts";
import { BackIcon, ChevronRightIcon } from "../icons.tsx";
import { useSettingsShown } from "../settings/vault-settings.ts";
import { useVaultListing } from "./vault-listing.ts";
import { t } from "../../lib/i18n/index.ts";
import { anyWeek, dateInFull, monthName, weekdayInitial, weekdayName } from "../days/day-text.ts";
import { dailyNotesMessages } from "./daily-notes.messages.ts";

/** The days that have a daily note, from the vault as listed, and whether that is all of them. */
const useDaysWithNotes = (): { readonly days: ReadonlySet<Day>; readonly known: boolean } => {
  const { dailyNotesFolder: folder, off } = useSettingsShown();
  const listing = useVaultListing();
  const files = useSyncExternalStore(listing.subscribe, listing.files);
  const provisional = useSyncExternalStore(listing.subscribe, listing.provisional);
  const days = useMemo(
    () =>
      folder === undefined || files === undefined
        ? new Set<Day>()
        : daysWithNotes(
            folder,
            files.targets.map(({ path }) => path),
          ),
    [folder, files],
  );
  return { days, known: off === undefined && files !== undefined && !provisional };
};

/** Where the keys that move lead from `day`, `week` being the one it is in: undefined past the last day there is. */
const dayByKey = (
  day: Day,
  week: readonly (Day | undefined)[],
): Readonly<Record<string, () => Day | undefined>> => ({
  ArrowLeft: () => dayAway(day, -1),
  ArrowRight: () => dayAway(day, 1),
  ArrowUp: () => dayAway(day, -7),
  ArrowDown: () => dayAway(day, 7),
  Home: () => week.find((each) => each !== undefined),
  End: () => week.findLast((each) => each !== undefined),
  PageUp: () => monthAway(day, -1),
  PageDown: () => monthAway(day, 1),
});

/** What a day is called, and, where it is `known`, whether it has a note. */
const dayName = (day: Day, hasNote: boolean, known: boolean): string => {
  const date = dateInFull(day);
  if (hasNote) return t(dailyNotesMessages.dayWithNote, { date });
  return known ? t(dailyNotesMessages.dayWithoutNote, { date }) : date;
};

/** The day in the calendar inside `container` that the focus goes to: the one it opened at, or was last moved to. */
export const dayToFocus = (container: Element | null): HTMLElement | null =>
  container?.querySelector<HTMLElement>(".calendar-day[tabindex='0']") ?? null;

/**
 * The calendar (月曆, DayNav in docs/design-system.md): a month at a time,
 * with a dot under each day that has a daily note. The arrow keys move over
 * the days, the ARIA grid's way, and on into the months around.
 */
export const Calendar = (props: {
  /** The day being looked at: the calendar opens at its month. */
  readonly shown: Day;
  readonly today: Day;
  /** A day was chosen, by a key or with a pointer. */
  readonly onChoose: (day: Day, byKey: boolean) => void;
}) => {
  const { shown, today, onChoose } = props;
  /** The day the keys move from; its month is the one on screen. */
  const [at, setAt] = useState(shown);
  const month = monthOf(at);
  const { weekStartsOn } = useSettingsShown();
  const weeks = monthWeeks(month, weekStartsOn);
  const heads = anyWeek(weekStartsOn);
  const { days, known } = useDaysWithNotes();
  const titleId = useId();
  const grid = useRef<HTMLTableElement>(null);
  const movedByKey = useRef(false);
  const drawnFrom = useRef(weekStartsOn);
  useLayoutEffect(() => {
    // Weeks that start on another day now have another day where the focus is.
    const isShifted =
      drawnFrom.current !== weekStartsOn && grid.current?.contains(document.activeElement) === true;
    drawnFrom.current = weekStartsOn;
    if (!movedByKey.current && !isShifted) return;
    movedByKey.current = false;
    dayToFocus(grid.current)?.focus();
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const week = weeks.find((each) => each.includes(at)) ?? [];
    const move = dayByKey(at, week)[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const to = move();
    if (to === undefined || to === at) return;
    movedByKey.current = true;
    setAt(to);
  };

  const turn = (label: string, count: number, icon: ReactNode) => {
    const to = monthAway(at, count);
    return (
      <button
        type="button"
        className="day-nav-button"
        aria-label={label}
        disabled={to === undefined}
        onClick={() => setAt(to ?? at)}
      >
        {icon}
      </button>
    );
  };

  return (
    <div className="calendar">
      <div className="calendar-head">
        <h2 id={titleId} className="calendar-month" aria-live="polite">
          {monthName(month)}
        </h2>
        {turn(t(dailyNotesMessages.previousMonth), -1, <BackIcon />)}
        {turn(t(dailyNotesMessages.nextMonth), 1, <ChevronRightIcon />)}
      </div>
      <div className="calendar-weeks">
        <table ref={grid} role="grid" aria-labelledby={titleId} onKeyDown={onKeyDown}>
          <thead>
            <tr>
              {heads.map((day) => (
                <th key={day} scope="col" abbr={weekdayName(day)}>
                  {weekdayInitial(day)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week, row) => (
              // By its place: weeks that come to start on another day keep the focus in the grid.
              <tr key={row}>
                {week.map((day, weekday) =>
                  day === undefined ? (
                    <td key={weekday} />
                  ) : (
                    <td key={weekday} role="gridcell" aria-selected={day === shown}>
                      <button
                        type="button"
                        className="calendar-day"
                        data-day={day}
                        data-has-note={days.has(day) ? "" : undefined}
                        data-outside={monthOf(day) === month ? undefined : ""}
                        data-shown={day === shown ? "" : undefined}
                        aria-current={day === today ? "date" : undefined}
                        aria-label={dayName(day, days.has(day), known)}
                        tabIndex={day === at ? 0 : -1}
                        // A click made by a key counts no presses.
                        onClick={(event) => onChoose(day, event.detail === 0)}
                      >
                        {Number(day.slice(8))}
                      </button>
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="calendar-legend">{t(dailyNotesMessages.legend)}</p>
    </div>
  );
};
