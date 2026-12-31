import type { RefObject } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { DayNav } from "./day-nav.tsx";
import { NoteName, type NoteNameHandle } from "./note-name.tsx";
import { NoteTitle } from "./note-title.tsx";
import { useTitlesNow } from "./note-titles.ts";
import { useSaving } from "./saving-context.ts";
import { weekdayName } from "../days/day-text.ts";

/** The name a daily note will have, while there is no file to rename. */
const DayName = (props: { readonly day: Day }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <header className="note-name-head">
      <div className="note-name-line">
        <h1 ref={heading} className="note-name">
          {props.day}
        </h1>
        <span className="note-name-weekday">{weekdayName(props.day)}</span>
      </div>
    </header>
  );
};

/**
 * The top of the text column: the title of the note at `path` with its file
 * name under it, or its name where it has none of its own, or the day
 * alone while it has none, and beside a day what leads to the others. It
 * stays from note to note, only the name being another's: so `DayNav` keeps
 * its place, and takes a press, while the next day's note is read.
 */
export const NoteHead = (props: {
  /** Another one is another note or day; the same note at another path is not. */
  readonly visit: number;
  readonly path: NotePath | undefined;
  /** The day the note is of; undefined for any other note. */
  readonly day: Day | undefined;
  readonly nameRef: RefObject<NoteNameHandle | null>;
}) => {
  const { visit, path, day, nameRef } = props;
  const { clock } = useSaving();
  const titles = useTitlesNow();
  const title = path === undefined ? undefined : titles.own(path);
  if (path === undefined && day === undefined) return null;
  return (
    <div className="note-name-column">
      {path !== undefined ? (
        <header key={visit} className="note-name-head">
          {title !== undefined && <NoteTitle ref={nameRef} path={path} title={title} />}
          <NoteName
            // Another element: the name as a heading of its own, or a line under the title.
            key={title === undefined ? "name" : "file"}
            ref={title === undefined ? nameRef : undefined}
            path={path}
            title={title}
            weekday={day === undefined ? undefined : weekdayName(day)}
          />
        </header>
      ) : (
        day !== undefined && <DayName key={day} day={day} />
      )}
      {day !== undefined && <DayNav day={day} clock={clock} />}
    </div>
  );
};
