import {
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { FileVersion, NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import { use as putInUse } from "@kushi/core/core/panes/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { useMayTakeFocus, useOpening, usePanes, usePaneSelf } from "../panes/panes.tsx";
import { useNotices } from "../notice/notices.ts";
import { RepeatedWords } from "../repeated-words/repeated-words.tsx";
import { useOfferCommands } from "../shell/commands.ts";
import { inPhoneLayout, usePhoneLayout } from "../shell/phone-layout.ts";
import { usePageText } from "../shell/reading.ts";
import { LineTaskMenu } from "../tasks/line-task-menu.tsx";
import { LineTaskSheet } from "../tasks/line-task-sheet.tsx";
import { useMatchedRecords } from "../tasks/matched-records.ts";
import { createTasksOfNote, type LineTaskChoice } from "../tasks/note-tasks.ts";
import { useMoveTask } from "../tasks/move-task.tsx";
import { useStatusQuestion } from "../tasks/status-question.tsx";
import { useTaskStore } from "../tasks/task-store.ts";
import { DailyTasks } from "../tasks/daily-tasks.tsx";
import { MainNoteFiles } from "../tasks/main-note-files.tsx";
import { useNoteTitles } from "./note-titles.ts";
import { MainNoteTop } from "../tasks/main-note-top.tsx";
import { afterPaint } from "./after-paint.ts";
import { useComingBack } from "./coming-back.ts";
import { DayNotePlace, type PlaceToSay } from "./day-note-place.tsx";
import { type NewNote, openForPanes, type ShownNote } from "./note-editing.ts";
import { useEmbeddedNotes } from "./embedded-notes.tsx";
import { useImageStore } from "./image-store.ts";
import { useToWebp } from "./to-webp.ts";
import { useEnlargedImage } from "./enlarged-image.tsx";
import { useNoteImageMenu } from "./note-image-menu.tsx";
import type { NoteNameHandle } from "./note-name.tsx";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useDailyNoteDay } from "./use-daily-note-day.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** A daily note not made yet, and once it is, in the same editor. */
export type NoteOfDay = {
  /** Undefined once Kushi moved the note to where it is no daily note. */
  readonly day: Day | undefined;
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
  // On the pane as a whole it only says which one is in use.
  if (on === null || on === document.body || on.matches(".pane")) return false;
  return (
    on !== before || on.closest("input, textarea, [contenteditable], dialog, .day-nav") !== null
  );
};

/**
 * The editor on a note in a pane (窗格), under its name (`NoteHead`), saving
 * as it is edited; another note needs a new key, while one Kushi moves goes
 * on in the same editor at its new `path`. Several panes on one note
 * share its text and its saving (`openForPanes`): with no `file` it is open
 * in another one, and kept so. With `ofDay` in place of `file` the note is made once it is written
 * in: it stays the same editor then. While the day has nowhere to make it
 * (no `path`) there is no editor, only the tasks, which stay as they are
 * once there is.
 */
export const NoteEditor = (
  props: {
    /** The note's name, above. */
    readonly name: RefObject<NoteNameHandle | null>;
    /** Called once the note can be typed in. */
    readonly onShown?: () => void;
    /** The ID of the task whose main note (主筆記) it is: its title is above, not the note's name. */
    readonly mainNoteOf?: string | undefined;
  } & (
    | {
        /** Where the note is, which Kushi may move while it is open. */
        readonly path: NotePath;
        /** Where it was as it was opened; another one opens another note here. */
        readonly openAt: NotePath;
        readonly file: NoteFile | undefined;
        readonly ofDay?: undefined;
      }
    | {
        readonly path: NotePath | undefined;
        readonly openAt: NotePath | undefined;
        readonly file?: undefined;
        readonly ofDay: NoteOfDay;
      }
  ),
) => {
  const host = useRef<HTMLDivElement>(null);
  /** The note as it is shown here. */
  const here = useRef<ShownNote | undefined>(undefined);
  const vault = useVault();
  const { autosaves, clock, openNotes, leftNotes } = useSaving();
  const notices = useNotices();
  const listing = useVaultListing();
  const noteTitles = useNoteTitles();
  const comingBack = useComingBack();
  const opening = useOpening();
  const recorder = useRecorder();
  const imageStore = useImageStore();
  const toWebp = useToWebp();
  const embeddedNotes = useEmbeddedNotes();
  const taskStore = useTaskStore();
  const matchedRecords = useMatchedRecords();
  const [lineTask, setLineTask] = useState<LineTaskChoice>();
  const { ask, question } = useStatusQuestion();
  const { move, choice } = useMoveTask();
  const { path, openAt, file, onShown, ofDay, name, mainNoteOf } = props;
  const newNote = ofDay?.newNote;
  const dailyOf = useDailyNoteDay(path);
  const day = ofDay === undefined ? dailyOf : ofDay.day;
  const mayTakeFocus = useMayTakeFocus();
  const pane = usePaneSelf();
  const panes = usePanes();
  const [focusBefore] = useState(() => document.activeElement);
  const { reading } = usePageText({
    canWrite: path !== undefined,
    startsWriting: () => openAt !== undefined && openNotes.opensToWrite(openAt),
    begin: (point) => here.current?.view.beginWriting(point),
    end: () => here.current?.view.setReading(true),
  });
  const isRead = useEffectEvent(() => reading);
  useEffect(() => {
    if (host.current === null || openAt === undefined) return undefined;
    const services = {
      autosaves,
      clock,
      notices,
      relistVault: () => void listing.list(),
      noteWritten: (at: NotePath, version: FileVersion, modifiedAt = clock.now().getTime()) =>
        listing.written(at, modifiedAt, version),
      linkFiles: {
        current: noteTitles.files,
        written: listing.writtenSince,
        onChange: noteTitles.subscribeFiles,
      },
      filesProvisional: listing.provisional,
      checkOnComingBack: comingBack.checkNote,
      openNotes,
      leftNotes,
      tasks: createTasksOfNote({
        store: taskStore,
        records: matchedRecords,
        clock,
        notices,
      }),
      recorder,
      openInUse: panes.open,
      imageStore,
      toWebp,
      embeddedNotes,
    };
    const openHere = () => {
      if (file !== undefined) return openForPanes({ vault, path: openAt, file }, services);
      if (newNote !== undefined) return openForPanes({ vault, path: openAt, newNote }, services);
      return panic("an editor on neither a note nor a day");
    };
    // In another pane too, it is one note open once; a day's also where its place was another then.
    const openAlready = openNotes.get(openAt) ?? (newNote && openNotes.toBeMadeFor(newNote.day));
    const shown = (openAlready ?? openHere()).showIn({
      ...pane,
      host: host.current,
      leave: opening.leave,
      open: (at: NotePath, beside = false) =>
        (beside ? opening.openBeside : opening.open)({ kind: "file", path: at }),
      use: () => panes.change((layout) => putInUse(layout, pane.id)),
      focusNoteName: () => name.current?.focusAtEnd() ?? false,
      questions: { openChoice: setLineTask, ask, move },
      newNote,
    });
    here.current = shown;
    shown.view.setReading(isRead());
    openNotes.openedToWrite(openAt);
    if (file !== undefined) openAlready?.wasRead(file);
    onShown?.();
    // A day's has no reading before it to say so.
    if (newNote !== undefined && pane.inUse()) afterPaint(panes.firstShown);
    // Ready to be written in; on a phone the keyboard would cover the tasks.
    if (newNote !== undefined && !inPhoneLayout() && mayTakeFocus() && !focusIsTaken(focusBefore)) {
      shown.focus();
    }
    return shown.close;
  }, [
    vault,
    openAt,
    file,
    newNote,
    autosaves,
    clock,
    openNotes,
    leftNotes,
    notices,
    listing,
    noteTitles,
    comingBack,
    opening,
    recorder,
    imageStore,
    toWebp,
    embeddedNotes,
    taskStore,
    matchedRecords,
    ask,
    move,
    onShown,
    focusBefore,
    mayTakeFocus,
    name,
    pane,
    panes,
  ]);
  useEffect(() => here.current?.view.setReading(reading), [reading]);
  // Not in the effect above, which ends with the page gone already.
  useLayoutEffect(() => () => here.current?.leaving(), []);
  const imageMenu = useNoteImageMenu(path, () => here.current?.focus());
  const [hostElement, setHostElement] = useState<HTMLElement | null>(null);
  const isHost = useCallback((element: HTMLDivElement | null) => {
    host.current = element;
    setHostElement(element);
  }, []);
  const enlargedImage = useEnlargedImage(path, hostElement, reading);
  /** Whether 重複的字詞 are marked in it: not kept, so a note opens without. */
  const [marksWords, setMarksWords] = useState(false);
  const viewHere = useCallback(() => here.current?.view, []);
  const hasEditor = path !== undefined;
  useOfferCommands(
    useMemo(
      () =>
        hasEditor
          ? {
              repeatedWords: () => setMarksWords((last) => !last),
            }
          : undefined,
      [hasEditor],
    ),
  );
  const LineTask = usePhoneLayout() ? LineTaskSheet : LineTaskMenu;
  return (
    <>
      {mainNoteOf !== undefined && path !== undefined && (
        <MainNoteTop
          key={mainNoteOf}
          taskId={mainNoteOf}
          path={path}
          clock={clock}
          nameRef={name}
        />
      )}
      {day !== undefined && <DailyTasks day={day} clock={clock} />}
      {ofDay?.said !== undefined && ofDay.day !== undefined && (
        <DayNotePlace day={ofDay.day} place={ofDay.said} made={ofDay.madeAt !== undefined} />
      )}
      {path !== undefined && (
        <div ref={isHost} className="note-text-host" onContextMenu={imageMenu.onContextMenu} />
      )}
      {marksWords && hostElement !== null && <RepeatedWords host={hostElement} view={viewHere} />}
      {mainNoteOf !== undefined && path !== undefined && (
        <MainNoteFiles path={path} clock={clock} />
      )}
      {lineTask !== undefined && (
        <LineTask
          choice={lineTask}
          clock={clock}
          onClose={() => setLineTask((now) => (now === lineTask ? undefined : now))}
        />
      )}
      {imageMenu.overlays}
      {enlargedImage}
      {question}
      {choice}
    </>
  );
};
