import type { ReactNode } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { BackIcon, ChevronRightIcon } from "../icons.tsx";
import { useHeadingFocus } from "../shell/page-focus.ts";
import "../styles/task-week.css";

type Turn = {
  readonly label: string;
  /** A day of what it goes to; undefined past the days there are. */
  readonly to: Day | undefined;
};

/** Over 一週 and 一個月: which it is, and the ways to the one before, the one it is now, and the one after. */
export const TurnHead = (props: {
  readonly title: string;
  readonly previous: Turn;
  readonly now: { readonly label: string; readonly to: Day };
  readonly next: Turn;
  readonly onTurn: (to: Day) => void;
}) => {
  const { now, onTurn } = props;
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const turn = ({ label, to }: Turn, icon: ReactNode) => (
    <button
      type="button"
      className="day-nav-button"
      aria-label={label}
      disabled={to === undefined}
      onClick={() => to !== undefined && onTurn(to)}
    >
      {icon}
    </button>
  );
  return (
    <header className="week-head">
      <h1 ref={heading} className="week-range" aria-live="polite">
        {props.title}
      </h1>
      {turn(props.previous, <BackIcon />)}
      <button type="button" className="week-now" onClick={() => onTurn(now.to)}>
        {now.label}
      </button>
      {turn(props.next, <ChevronRightIcon />)}
    </header>
  );
};
