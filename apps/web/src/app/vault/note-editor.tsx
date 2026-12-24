import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { type Day, weekdayOf } from "@kushi/core/core/tasks/index.ts";
import type { FileVersion, NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import { useNotices } from "../notice/notices.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { DailyTasks } from "../tasks/daily-tasks.tsx";
import { useComingBack } from "./coming-back.ts";
import { DayNotePlace, type PlaceToSay } from "./day-note-place.tsx";
import { editAndSave, type NewNote } from "./note-editing.ts";
import { NoteName, type NoteNameHandle } from "./note-name.tsx";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useDailyNoteDay } from "./use-daily-note-day.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** The name a daily note will have, while there is no file to rename. */
const DayName = (props: { readonly day: Day }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <header className="note-name-column">
      <div className="note-name-line">
        <h1 ref={heading} className="note-name">
          {props.day}
        </h1>
        <span className="note-name-weekday">{weekdayOf(props.day)}</span>
      </div>
    </header>
  );
};

/** A day with nowhere to make its note: its name, its tasks, and what is in the way. */
export const DayWithoutNote = (props: { readonly day: Day; readonly said: PlaceToSay }) => {
  const { clock } = useSaving();
  return (
    <>
      <DayName day={props.day} />
      <DailyTasks day={props.day} clock={clock} />
      <DayNotePlace day={props.day} place={props.said} />
    </>
  );
};

/** A daily note not made yet, and once it is, in the same editor. */
export type NoteOfDay = NewNote & {
  readonly day: Day;
  /** Where the note was made; undefined until then. */
  readonly madeAt: NotePath | undefined;
  /** Where it will be, or what is in the way of making it; undefined for one found, not made here. */
  readonly said: PlaceToSay | undefined;
};

/** Whether the focus is where something is typed, so that it is not to be taken from there. */
const typingElsewhere = (): boolean =>
  (document.activeElement?.closest("input, textarea, [contenteditable], dialog") ?? null) !== null;

/**
 * The editor on a note, saving as it is edited; another note needs a new
 * key. With `ofDay` in place of `file` the note is made once it is written
 * in: it stays the same editor then, under the name of a note.
 */
export const NoteEditor = (
  props: {
    readonly path: NotePath;
    /** Called once the note can be typed in. */
    readonly onShown?: () => void;
  } & (
    | { readonly file: NoteFile; readonly ofDay?: undefined }
    | { readonly file?: undefined; readonly ofDay: NoteOfDay }
  ),
) => {
  const host = useRef<HTMLDivElement>(null);
  const name = useRef<NoteNameHandle>(null);
  const vault = useVault();
  const { autosaves, clock, openNotes } = useSaving();
  const notices = useNotices();
  const listing = useVaultListing();
  const comingBack = useComingBack();
  const router = useRouter();
  const recorder = useRecorder();
  const { path, file, onShown, ofDay } = props;
  const { place, made, opened, blankAgain, openAgain } = ofDay ?? {};
  const dailyOf = useDailyNoteDay(path);
  const day = ofDay?.day ?? dailyOf;
  useEffect(() => {
    if (host.current === null) return undefined;
    const services = {
      autosaves,
      clock,
      notices,
      relistVault: () => void listing.list(),
      noteWritten: (at: NotePath, version: FileVersion, modifiedAt = clock.now().getTime()) =>
        listing.written(at, modifiedAt, version),
      linkFiles: { current: listing.files, onChange: listing.subscribe },
      checkOnComingBack: comingBack.checkNote,
      leave: () => void router.navigate({ to: "/" }),
      open: (at: NotePath) => void router.navigate({ to: "/n/$", params: { _splat: at } }),
      openNotes,
      addOpenNote: openNotes.add,
      focusNoteName: () => name.current?.focusAtEnd() ?? false,
      recorder,
    };
    if (file !== undefined) {
      const close = editAndSave(host.current, { vault, path, file }, services);
      onShown?.();
      return close;
    }
    if (
      place === undefined ||
      made === undefined ||
      opened === undefined ||
      blankAgain === undefined ||
      openAgain === undefined
    ) {
      return undefined;
    }
    const newNote = { place, made, opened, blankAgain, openAgain };
    const close = editAndSave(host.current, { vault, path, newNote }, services);
    // Ready to be written in; on a phone the keyboard would cover the tasks.
    if (!inPhoneLayout() && !typingElsewhere()) openNotes.get(path)?.focusAtStart();
    return close;
  }, [
    vault,
    path,
    file,
    place,
    made,
    opened,
    blankAgain,
    openAgain,
    autosaves,
    clock,
    openNotes,
    notices,
    listing,
    comingBack,
    router,
    recorder,
    onShown,
  ]);
  const madeAt = ofDay === undefined ? path : ofDay.madeAt;
  return (
    <>
      {madeAt === undefined && ofDay !== undefined ? (
        <DayName day={ofDay.day} />
      ) : (
        <NoteName
          ref={name}
          path={madeAt ?? path}
          weekday={day === undefined ? undefined : weekdayOf(day)}
        />
      )}
      {day !== undefined && <DailyTasks day={day} clock={clock} />}
      {ofDay?.said !== undefined && (
        <DayNotePlace day={ofDay.day} place={ofDay.said} made={madeAt !== undefined} />
      )}
      <div ref={host} className="note-text-host" />
    </>
  );
};
