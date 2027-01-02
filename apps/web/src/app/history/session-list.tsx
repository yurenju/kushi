import { type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { HistoryVersion } from "@kushi/core/sync/protocol.ts";
import type { ChangeHistory } from "@kushi/core/workflows/change-history/change-history.ts";
import {
  comparedOf,
  sessionDaysOf,
  type WritingSession,
} from "@kushi/core/workflows/change-history/writing-sessions.ts";
import { t } from "../../lib/i18n/index.ts";
import { dayHeading } from "../activity/activity-view.ts";
import { authorOf, changeText, timesOf } from "./history-text.ts";
import { historyMessages } from "./history.messages.ts";
import { useComparison } from "./use-comparison.ts";

/** Whether `element` has been in sight since it is there. */
const useSeen = (element: RefObject<Element | null>): boolean => {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const target = element.current;
    if (seen || target === null) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some(({ isIntersecting }) => isIntersecting)) setSeen(true);
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [element, seen]);
  return seen;
};

/** What is the same for every row of the list. */
type OfList = {
  readonly history: ChangeHistory;
  readonly versions: readonly HistoryVersion[];
  /** What is looked at beside the list; undefined where that is another page, in the phone layout. */
  readonly chosen: WritingSession | undefined;
  /** What could not be read is asked for again once it can be. */
  readonly online: boolean;
  /** Looks at a writing session, or at one version of one, `alone`. */
  readonly onChoose: (session: WritingSession, alone: boolean) => void;
};

/** One writing session, or one version of it `alone`: when, and, once it is in sight, how much that changed. */
const Row = (
  props: OfList & {
    readonly id?: string;
    readonly session: WritingSession;
    readonly alone: boolean;
  },
) => {
  const { history, versions, chosen, session, alone } = props;
  const button = useRef<HTMLButtonElement>(null);
  const seen = useSeen(button);
  const comparison = useComparison(
    history,
    seen ? comparedOf(versions, session, "before") : undefined,
    props.online,
  );
  const time = timesOf(session);
  const isNow = session.newest.id === versions[0]?.id;
  const isChosen =
    chosen !== undefined &&
    chosen.newest.id === session.newest.id &&
    chosen.oldest.id === session.oldest.id;
  return (
    <button
      ref={button}
      id={props.id}
      type="button"
      className="history-session"
      aria-current={isChosen || undefined}
      onClick={() => props.onChoose(session, alone)}
    >
      <span className="history-time">{isNow ? t(historyMessages.now, { time }) : time}</span>
      {!alone && <span className="history-about">{authorOf(session)}</span>}
      <span className="history-about">
        {/* Its line is there before what is in it. */}
        {comparison?._tag === "Compared" ? changeText(comparison.difference) : "\u00A0"}
      </span>
    </button>
  );
};

/** A writing session of several versions, which can be split into them (分成 n 個版本看). */
const Session = (props: OfList & { readonly session: WritingSession }) => {
  const { session, chosen } = props;
  const id = useId();
  const count = session.versions.length;
  // One of them by itself is looked at as the list opens: it is there to be seen.
  const [split, setSplit] = useState(
    () =>
      count > 1 &&
      chosen?.versions.length === 1 &&
      session.versions.some((version) => version.id === chosen.newest.id),
  );
  return (
    <li>
      <Row {...props} id={`${id}-row`} alone={false} />
      {count > 1 && (
        <button
          type="button"
          className="history-split"
          aria-describedby={`${id}-row`}
          aria-expanded={split}
          aria-controls={split ? id : undefined}
          onClick={() => setSplit(!split)}
        >
          {split ? t(historyMessages.merge) : t(historyMessages.split, { count })}
        </button>
      )}
      {split && (
        <ul id={id} className="history-versions">
          {session.versions.map((version) => (
            <li key={version.id}>
              <Row
                {...props}
                session={{ versions: [version], newest: version, oldest: version }}
                alone
              />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

/** The writing sessions (一次寫作) of a note, day by day, newest first. */
export const SessionList = (props: OfList & { readonly today: Day }) => (
  <nav className="history-list" aria-label={t(historyMessages.title)}>
    {sessionDaysOf(props.versions).map(({ day, sessions }) => (
      <section key={day}>
        <h2>{dayHeading(day, props.today)}</h2>
        <ul>
          {sessions.map((session) => (
            // By its first version: it goes on as more is written.
            <Session key={session.oldest.id} {...props} session={session} />
          ))}
        </ul>
      </section>
    ))}
  </nav>
);
