import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { type Day, weekdayOf } from "@kushi/core/core/tasks/index.ts";
import type { FileVersion, NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { useNotices } from "../notice/notices.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { inPhoneLayout, usePhoneLayout } from "../shell/phone-layout.ts";
import { LineTaskMenu } from "../tasks/line-task-menu.tsx";
import { LineTaskSheet } from "../tasks/line-task-sheet.tsx";
import { useMatchedRecords } from "../tasks/matched-records.ts";
import { createTasksOfNote, type LineTaskChoice } from "../tasks/note-tasks.ts";
import { useTaskStore } from "../tasks/task-store.ts";
import { DailyTasks } from "../tasks/daily-tasks.tsx";
import { useComingBack } from "./coming-back.ts";
import { DayNav } from "./day-nav.tsx";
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
    <header className="note-name-head">
      <div className="note-name-line">
        <h1 ref={heading} className="note-name">
          {props.day}
        </h1>
        <span className="note-name-weekday">{weekdayOf(props.day)}</span>
      </div>
    </header>
  );
};

/** A daily note not made yet, and once it is, in the same editor. */
export type NoteOfDay = {
  readonly day: Day;
  /** How it is made; another one mounts the editor again. */
  readonly newNote: NewNote;
  /** Where the note was made; undefined until then. */
  readonly madeAt: NotePath | undefined;
  /** Where it will be, or what is in the way of making it; undefined while not known, and for one found, not made here. */
  readonly said: PlaceToSay | undefined;
};

/**
 * Whether the focus is not to be taken from where it is: where something is
 * typed, on what leads from day to day (`DayNav`), or anywhere the person
 * went since the page opened, when it was on `before`.
 */
const focusIsTaken = (before: Element | null): boolean => {
  const { activeElement: on } = document;
  if (on === null || on === document.body) return false;
  return (
    on !== before || on.closest("input, textarea, [contenteditable], dialog, .day-nav") !== null
  );
};

/**
 * The editor on a note, saving as it is edited; another note needs a new
 * key. With `ofDay` in place of `file` the note is made once it is written
 * in: it stays the same editor then, under the name of a note. While the
 * day has nowhere to make it (no `path`) there is no editor, only the name
 * and the tasks, which stay as they are once there is.
 */
export const NoteEditor = (
  props: {
    /** Called once the note can be typed in. */
    readonly onShown?: () => void;
  } & (
    | { readonly path: NotePath; readonly file: NoteFile; readonly ofDay?: undefined }
    | {
        readonly path: NotePath | undefined;
        readonly file?: undefined;
        readonly ofDay: NoteOfDay;
      }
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
  const taskStore = useTaskStore();
  const matchedRecords = useMatchedRecords();
  const [lineTask, setLineTask] = useState<LineTaskChoice>();
  const { path, file, onShown, ofDay } = props;
  const newNote = ofDay?.newNote;
  const dailyOf = useDailyNoteDay(path);
  const day = ofDay?.day ?? dailyOf;
  const [focusBefore] = useState(() => document.activeElement);
  useEffect(() => {
    if (host.current === null || path === undefined) return undefined;
    const services = {
      autosaves,
      clock,
      notices,
      relistVault: () => void listing.list(),
      noteWritten: (at: NotePath, version: FileVersion, modifiedAt = clock.now().getTime()) =>
        listing.written(at, modifiedAt, version),
      linkFiles: { current: listing.files, onChange: listing.subscribe },
      filesProvisional: listing.provisional,
      checkOnComingBack: comingBack.checkNote,
      leave: () => void router.navigate({ to: "/" }),
      open: (at: NotePath) => void router.navigate({ to: "/n/$", params: { _splat: at } }),
      openNotes,
      addOpenNote: openNotes.add,
      tasks: createTasksOfNote({
        store: taskStore,
        records: matchedRecords,
        clock,
        openChoice: setLineTask,
      }),
      focusNoteName: () => name.current?.focusAtEnd() ?? false,
      recorder,
    };
    if (file !== undefined) {
      const close = editAndSave(host.current, { vault, path, file }, services);
      onShown?.();
      return close;
    }
    if (newNote === undefined) return panic("an editor on neither a note nor a day");
    const close = editAndSave(host.current, { vault, path, newNote }, services);
    // Ready to be written in; on a phone the keyboard would cover the tasks.
    if (!inPhoneLayout() && !focusIsTaken(focusBefore)) openNotes.get(path)?.focusAtStart();
    return close;
  }, [
    vault,
    path,
    file,
    newNote,
    autosaves,
    clock,
    openNotes,
    notices,
    listing,
    comingBack,
    router,
    recorder,
    taskStore,
    matchedRecords,
    onShown,
    focusBefore,
  ]);
  const LineTask = usePhoneLayout() ? LineTaskSheet : LineTaskMenu;
  const at = ofDay === undefined ? path : ofDay.madeAt;
  return (
    <>
      <div className="note-name-column">
        {at === undefined ? (
          day !== undefined && <DayName day={day} />
        ) : (
          <NoteName ref={name} path={at} weekday={day === undefined ? undefined : weekdayOf(day)} />
        )}
        {day !== undefined && <DayNav day={day} clock={clock} />}
      </div>
      {day !== undefined && <DailyTasks day={day} clock={clock} />}
      {ofDay?.said !== undefined && (
        <DayNotePlace day={ofDay.day} place={ofDay.said} made={at !== undefined} />
      )}
      {path !== undefined && <div ref={host} className="note-text-host" />}
      {lineTask !== undefined && (
        <LineTask
          choice={lineTask}
          clock={clock}
          onClose={() => setLineTask((now) => (now === lineTask ? undefined : now))}
        />
      )}
    </>
  );
};
