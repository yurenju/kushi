import { useRouteContext } from "@tanstack/react-router";
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isDay } from "@kushi/core/core/tasks/index.ts";
import {
  type InvalidNotePath,
  isCanvas,
  isNote,
  type NoteFile,
  type NotePath,
  parseNotePath,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import type { AutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { err, gen, match, ok, type Result, unreachable } from "@kushi/core/lib/result/index.ts";
import { afterPaint } from "./after-paint.ts";
import { CanvasPage } from "../canvas/canvas-page.tsx";
import {
  useOpening,
  usePaneId,
  usePaneInUse,
  usePaneItem,
  usePanes,
  usePaneSelf,
} from "../panes/panes.tsx";
import type { Startup } from "../startup.ts";
import { MainNoteOffNotice } from "../tasks/tasks-off-notice.tsx";
import { useMainNoteOf, useTabTitle } from "../tasks/main-note.ts";
import { DayPage } from "./day-page.tsx";
import { type Moves, useMoves } from "./moves.ts";
import { NoNote, NotThere } from "./no-note.tsx";
import { NoteEditor } from "./note-editor.tsx";
import { NoteHead } from "./note-head.tsx";
import type { NoteNameHandle } from "./note-name.tsx";
import { useNoteTitles } from "./note-titles.ts";
import { openFile } from "./open-file.ts";
import { useRecentNotes } from "./recent-notes.ts";
import { useSaving } from "./saving-context.ts";
import { useDailyNoteDay } from "./use-daily-note-day.ts";
import { useVault } from "./vault-context.ts";
import { failureOf, fileAt, type Operation } from "@kushi/core/sync/diagnostics/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { sizeFor } from "@kushi/core/workflows/recording.ts";
import { useRecorder } from "./recording.ts";
import { pageMessages } from "../routes/routes.messages.ts";
import { t } from "../../lib/i18n/index.ts";

class NotANote {
  readonly _tag = "NotANote";
}

/** The note an address names: a valid path to a Markdown file. */
const noteToOpen = (raw: string): Result<NotePath, InvalidNotePath | NotANote> =>
  match(parseNotePath(raw), {
    Ok: ({ value: path }): Result<NotePath, InvalidNotePath | NotANote> =>
      isNote(path) ? ok(path) : err(new NotANote()),
    Err: ({ error }) => err(error),
  });

/** How starting goes, told of the pane in use only: the others begin once what that one has is there. */
const useStartupHere = (): Startup => {
  const { startup } = useRouteContext({ from: "__root__" });
  const panes = usePanes();
  const pane = usePaneSelf();
  return useMemo(
    () => ({
      ...startup,
      noteOpening: (note) => {
        if (pane.inUse()) startup.noteOpening(note);
      },
      noteShown: (done) => {
        if (!pane.inUse()) return;
        startup.noteShown(done);
        afterPaint(panes.firstShown);
      },
    }),
    [startup, panes, pane],
  );
};

/** Reads the note the address names (`openFile`). */
const openNote = (
  vault: Vault,
  autosaves: AutosaveGroup,
  moves: Moves,
  raw: string,
  operation: Operation<"NoteOpened">,
) =>
  gen(async function* () {
    const path = yield* noteToOpen(raw);
    return yield* await openFile(vault, autosaves, moves, path, operation);
  });

type Loaded =
  | { readonly _tag: "Loading" }
  | {
      readonly _tag: "Opened";
      readonly path: NotePath;
      /** What was read; undefined when it is open in another pane (窗格), which is the note as it is. */
      readonly file: NoteFile | undefined;
      readonly onShown: () => void;
    }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable" };

/** The note at `path`, or whatever else its address names. */
const pathNamed = (raw: string | undefined): NotePath | undefined => {
  const named = raw === undefined ? undefined : noteToOpen(raw);
  return named?._tag === "Ok" ? named.value : undefined;
};

/**
 * The note at `/n/<note path>` (ADR 0004), in the editor: one visit to it,
 * read as that begins. It stays as it is while Kushi moves the note and
 * `raw` becomes another; anything else opened needs a new key.
 */
const NotePage = (props: {
  readonly raw: string;
  /** Told whether there was a note to open as the page shows that, and undefined as it is left. */
  readonly onRead: (opened: boolean | undefined) => void;
  readonly name: RefObject<NoteNameHandle | null>;
  /** The ID of the task whose main note (主筆記) it is, if it is one. */
  readonly mainNoteOf: string | undefined;
}) => {
  const vault = useVault();
  const { autosaves, openNotes } = useSaving();
  const recentNotes = useRecentNotes();
  const used = usePaneInUse();
  const moves = useMoves();
  const opening = useOpening();
  const recorder = useRecorder();
  const noteTitles = useNoteTitles();
  const startup = useStartupHere();
  const { onRead, name } = props;
  /** The address as the visit began. */
  const [raw] = useState(props.raw);
  const [state, setState] = useState<Loaded>({ _tag: "Loading" });

  useEffect(() => {
    let live = true;
    startup.noteOpening(raw);
    const status = remoteOf(vault);
    const operation = recorder.start("NoteOpened");
    /** Set once the note can be typed in: tells it was opened without waiting for the screen. */
    let painted: (() => void) | undefined;
    const named = noteToOpen(raw);
    /** Where the note is, for what is recorded; nothing when the address names none. */
    const at = named._tag === "Ok" ? { path: fileAt(named.value) } : {};
    const show = (path: NotePath, file: NoteFile | undefined) => {
      if (file !== undefined) noteTitles.noteRead(path, file.text);
      operation.step("render");
      const onShown = () => {
        painted ??= afterPaint(() =>
          operation.end({
            outcome: "opened",
            path: fileAt(path, file && sizeFor(operation, file.text)),
            from: status === undefined ? "folder" : file && status.noteFrom?.(file),
          }),
        );
        startup.noteShown(true);
      };
      setState({ _tag: "Opened", path, file, onShown });
      onRead(true);
    };
    const inAnother = named._tag === "Ok" ? openNotes.get(named.value) : undefined;
    // Open in another pane it is not read: what is typed there, not saved yet, is the note.
    const letGo = inAnother?.isMade() === true ? inAnother.keepOpen() : undefined;
    if (letGo !== undefined && named._tag === "Ok") show(named.value, undefined);
    else
      void openNote(vault, autosaves, moves, raw, operation).then((read) => {
        if (!live) return;
        if (read._tag === "Err") {
          operation.end({ outcome: "failed", ...at, ...failureOf(read.error) });
          startup.noteShown(false);
        }
        if (read._tag === "Ok" && read.value.moved) {
          operation.end({ outcome: "moved", ...at });
          // Its own address opens it.
          opening.turnInto({ kind: "file", path: read.value.path });
          return;
        }
        match(read, {
          Ok: ({ value: { path, file } }) => show(path, file),
          Err: ({ error }) => {
            operation.step("render");
            const failed = match(error, {
              InvalidNotePath: (): Loaded => ({ _tag: "NotFound" }),
              NotANote: (): Loaded => ({ _tag: "NotFound" }),
              FileNotFound: (): Loaded => ({ _tag: "NotFound" }),
              NotUtf8: (): Loaded => ({ _tag: "Unreadable" }),
              VaultAccessFailed: (): Loaded => ({ _tag: "Unreadable" }),
            });
            setState(failed);
            onRead(false);
          },
        });
      });
    return () => {
      live = false;
      letGo?.();
      onRead(undefined);
      painted?.();
      // Only when it was not there yet: an operation ends once.
      operation.end({ outcome: "left", ...at });
    };
  }, [vault, autosaves, openNotes, moves, opening, raw, recorder, noteTitles, startup, onRead]);

  /** Where the note open here is now. */
  const path = state._tag === "Opened" ? (pathNamed(props.raw) ?? state.path) : undefined;
  // However it was opened (the tree, a link, the quick switcher, the app loaded again), or its pane went to.
  useEffect(() => {
    if (used && path !== undefined) recentNotes.opened(path);
  }, [used, path, recentNotes]);
  switch (state._tag) {
    case "Loading":
      return null;
    case "Opened":
      return (
        <NoteEditor
          name={name}
          path={path ?? state.path}
          openAt={state.path}
          file={state.file}
          onShown={state.onShown}
          mainNoteOf={props.mainNoteOf}
        />
      );
    case "NotFound":
      return <NotThere path={raw}>{t(pageMessages.noteNotFound)}</NotThere>;
    case "Unreadable":
      return <NoNote>{t(pageMessages.noteUnreadable)}</NoNote>;
    default:
      return unreachable(state);
  }
};

/**
 * One visit of a pane (窗格) to a note or a day: from its opening until
 * something else is opened there, whatever the note's path becomes meanwhile.
 * Each has a page and an editor of its own, also when it is back at a note
 * just left: what was read for the visit before is not what the file holds.
 */
type Visit = {
  readonly id: number;
  /** What the address names now, while it is a file, and the day while it is one. */
  readonly raw: string | undefined;
  readonly dayNamed: string | undefined;
  /** The day it began at, with no daily note. */
  readonly day: string | undefined;
  /** Where that day's note was made or found, in the editor there; its address follows. */
  readonly madeAt: NotePath | undefined;
  /** Whether Kushi moved the day's note since: it is a note as any other. */
  readonly moved: boolean;
};

/** The visit there is once the pane shows `raw` or `dayNamed`. */
const visitOf = (
  last: Visit,
  raw: string | undefined,
  dayNamed: string | undefined,
  /** Whether the pane shows the note at a path already. */
  showsHere: (path: NotePath) => boolean,
): Visit => {
  if (last.raw === raw && last.dayNamed === dayNamed) return last;
  const path = pathNamed(raw);
  if (path !== undefined && showsHere(path)) {
    const moved = last.moved || last.raw !== undefined || path !== last.madeAt;
    return { ...last, raw, dayNamed, madeAt: path, moved };
  }
  return { id: last.id + 1, raw, dayNamed, day: dayNamed, madeAt: undefined, moved: false };
};

/**
 * What `/n/…` and `/day/…` show: a note, a canvas (白板), or a day with no
 * daily note yet.
 * One component for both, so that the editor a note was made in
 * stays as it is while the address becomes the note's.
 */
export const NoteOrDay = (): ReactNode => {
  const startup = useStartupHere();
  const { openNotes } = useSaving();
  const item = usePaneItem();
  const pane = usePaneId();
  const raw = item.kind === "file" ? item.path : undefined;
  const dayNamed = item.kind === "day" ? item.day : undefined;
  const [last, setVisit] = useState<Visit>({
    id: 0,
    raw,
    dayNamed,
    day: dayNamed,
    madeAt: undefined,
    moved: false,
  });
  const visit = visitOf(
    last,
    raw,
    dayNamed,
    (path) => openNotes.get(path)?.inPane(pane) !== undefined,
  );
  if (visit !== last) setVisit(visit);
  const { id, day, madeAt } = visit;
  const onMade = useCallback(
    (path: NotePath) => setVisit((now) => (now.id === id ? { ...now, madeAt: path } : now)),
    [id],
  );
  const name = useRef<NoteNameHandle>(null);
  const [read, setRead] = useState<
    { readonly visit: number; readonly opened: boolean | undefined } | undefined
  >(undefined);
  const onRead = useCallback((opened: boolean | undefined) => setRead({ visit: id, opened }), [id]);
  /** A day, or the note made on its page, as long as it is where it was made. */
  const atDay = day !== undefined && !visit.moved;
  const path = atDay ? undefined : pathNamed(raw);
  const dailyOf = useDailyNoteDay(path);
  const mainNoteOf = useMainNoteOf(path);
  useTabTitle(usePaneInUse() ? path : undefined, mainNoteOf);

  if (day !== undefined && !isDay(day))
    return <NoNote key={day}>{t(pageMessages.noteNotFound)}</NoNote>;
  if (day === undefined && raw === undefined) return null;
  if (day === undefined && raw !== undefined && isCanvas(raw)) {
    return <CanvasPage raw={raw} startup={startup} />;
  }
  const opened = visit.moved || (read?.visit === id ? read.opened : undefined);
  // The name of a daily note does not wait for its text, for what is beside it is to stay (`NoteHead`).
  // A main note has its task's title in its place (`MainNoteTop`).
  const showsName =
    (opened ?? dailyOf !== undefined) &&
    (mainNoteOf._tag === "None" || mainNoteOf._tag === "Unreadable");
  const mainNote = mainNoteOf._tag === "Of" ? mainNoteOf.task.id : undefined;
  return (
    <>
      <NoteHead
        visit={id}
        path={atDay ? madeAt : showsName ? path : undefined}
        day={atDay ? day : showsName ? dailyOf : undefined}
        nameRef={name}
      />
      {showsName && mainNoteOf._tag === "Unreadable" && <MainNoteOffNotice off={mainNoteOf.off} />}
      {day !== undefined ? (
        <DayPage
          key={id}
          day={day}
          atDay={dayNamed !== undefined}
          madeAt={madeAt}
          moved={visit.moved ? { dailyOf, mainNoteOf: mainNote } : undefined}
          onMade={onMade}
          name={name}
        />
      ) : (
        // Not for a moment as an ordinary note: what is above its text would move it down.
        raw !== undefined &&
        (mainNoteOf._tag !== "NotKnown" || opened === true) && (
          <NotePage key={id} raw={raw} onRead={onRead} name={name} mainNoteOf={mainNote} />
        )
      )}
    </>
  );
};
