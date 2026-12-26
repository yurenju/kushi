import { useRouteContext } from "@tanstack/react-router";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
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
import { useOpening, usePaneInUse, usePaneItem } from "../panes/panes.tsx";
import { MainNoteOffNotice } from "../tasks/tasks-off-notice.tsx";
import { useMainNoteOf, useTabTitle } from "../tasks/main-note.ts";
import { DayPage } from "./day-page.tsx";
import { type Moves, useMoves } from "./moves.ts";
import { NoNote, NotThere } from "./no-note.tsx";
import { NoteEditor } from "./note-editor.tsx";
import { NoteHead } from "./note-head.tsx";
import type { NoteNameHandle } from "./note-name.tsx";
import { openFile } from "./open-file.ts";
import { useRecentNotes } from "./recent-notes.ts";
import { useSaving } from "./saving-context.ts";
import { useDailyNoteDay } from "./use-daily-note-day.ts";
import { useVault } from "./vault-context.ts";
import { failureOf, fileAt, type Operation } from "@kushi/core/sync/diagnostics/index.ts";
import { remoteOf } from "../../adapters/remote-vault.ts";
import { sizeFor, useRecorder } from "./recording.ts";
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

/** How reading the note an address names went. */
type ReadAt = { readonly raw: string; readonly opened: boolean };

/** The note at `/n/<note path>` (ADR 0004), in the editor. */
const NotePage = (props: {
  readonly raw: string;
  /** Told as the page shows what was read, and with undefined as it is left. */
  readonly onRead: (read: ReadAt | undefined) => void;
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
  const { startup } = useRouteContext({ from: "__root__" });
  const { raw, onRead, name } = props;
  const [loaded, setLoaded] = useState<{ readonly raw: string; readonly state: Loaded }>({
    raw,
    state: { _tag: "Loading" },
  });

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
      setLoaded({ raw, state: { _tag: "Opened", path, file, onShown } });
      onRead({ raw, opened: true });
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
            const state = match(error, {
              InvalidNotePath: (): Loaded => ({ _tag: "NotFound" }),
              NotANote: (): Loaded => ({ _tag: "NotFound" }),
              FileNotFound: (): Loaded => ({ _tag: "NotFound" }),
              NotUtf8: (): Loaded => ({ _tag: "Unreadable" }),
              VaultAccessFailed: (): Loaded => ({ _tag: "Unreadable" }),
            });
            setLoaded({ raw, state });
            onRead({ raw, opened: false });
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
  }, [vault, autosaves, openNotes, moves, opening, raw, recorder, startup, onRead]);

  // Until this path is read, show nothing rather than the previous note.
  const state = loaded.raw === raw ? loaded.state : { _tag: "Loading" as const };
  // However it was opened (the tree, a link, the quick switcher, the app loaded again), or its pane went to.
  const openedAt = state._tag === "Opened" ? state.path : undefined;
  useEffect(() => {
    if (used && openedAt !== undefined) recentNotes.opened(openedAt);
  }, [used, openedAt, recentNotes]);
  switch (state._tag) {
    case "Loading":
      return null;
    case "Opened":
      return (
        <NoteEditor
          key={raw}
          name={name}
          path={state.path}
          file={state.file}
          onShown={state.onShown}
          mainNoteOf={props.mainNoteOf}
        />
      );
    case "NotFound":
      return (
        <NotThere key={raw} path={raw}>
          {t(pageMessages.noteNotFound)}
        </NotThere>
      );
    case "Unreadable":
      return <NoNote key={raw}>{t(pageMessages.noteUnreadable)}</NoNote>;
    default:
      return unreachable(state);
  }
};

/**
 * What `/n/…` and `/day/…` show: a note, a canvas (白板), or a day with no
 * daily note yet.
 * One component for both, so that the editor a note was made in
 * stays as it is while the address becomes the note's.
 */
export const NoteOrDay = (): ReactNode => {
  const { startup } = useRouteContext({ from: "__root__" });
  const item = usePaneItem();
  const raw = item.kind === "file" ? item.path : undefined;
  const dayNamed = item.kind === "day" ? item.day : undefined;
  /** The note made on a day's page, for as long as that page is on screen. */
  const [made, setMade] = useState<
    | {
        readonly day: Day;
        readonly path: NotePath;
        /** Whether the address became the note's yet. */
        readonly arrived: boolean;
      }
    | undefined
  >(undefined);
  /** Counts the days' pages left for another, the same day's too: each has an editor of its own. */
  const [pagesLeft, setPagesLeft] = useState(0);
  if (made !== undefined) {
    if (raw === made.path) {
      if (!made.arrived) setMade({ ...made, arrived: true });
    } else if (made.arrived || dayNamed !== made.day) {
      setMade(undefined);
      setPagesLeft(pagesLeft + 1);
    }
  }
  const day = dayNamed ?? (raw === made?.path ? made?.day : undefined);
  const onMade = useCallback(
    (path: NotePath) => {
      if (day !== undefined) setMade({ day, path, arrived: false });
    },
    [day],
  );
  const name = useRef<NoteNameHandle>(null);
  const [read, setRead] = useState<ReadAt | undefined>(undefined);
  const named = day === undefined && raw !== undefined ? noteToOpen(raw) : undefined;
  const path = named?._tag === "Ok" ? named.value : undefined;
  const dailyOf = useDailyNoteDay(path);
  const mainNoteOf = useMainNoteOf(path);
  useTabTitle(usePaneInUse() ? path : undefined, mainNoteOf);

  if (day !== undefined && !isDay(day))
    return <NoNote key={day}>{t(pageMessages.noteNotFound)}</NoNote>;
  if (day === undefined && raw === undefined) return null;
  if (day === undefined && raw !== undefined && isCanvas(raw)) {
    return <CanvasPage raw={raw} startup={startup} />;
  }
  const madeAt = made?.day === day ? made?.path : undefined;
  const opened = read !== undefined && read.raw === raw ? read.opened : undefined;
  // The name of a daily note does not wait for its text, for what is beside it is to stay (`NoteHead`).
  // A main note has its task's title in its place (`MainNoteTop`).
  const showsName =
    (opened ?? dailyOf !== undefined) &&
    (mainNoteOf._tag === "None" || mainNoteOf._tag === "Unreadable");
  return (
    <>
      {day !== undefined ? (
        <NoteHead path={madeAt} day={day} nameRef={name} />
      ) : (
        <NoteHead
          path={showsName ? path : undefined}
          day={showsName ? dailyOf : undefined}
          nameRef={name}
        />
      )}
      {showsName && mainNoteOf._tag === "Unreadable" && <MainNoteOffNotice off={mainNoteOf.off} />}
      {day !== undefined ? (
        <DayPage
          key={`${day} ${pagesLeft}`}
          day={day}
          atDay={dayNamed !== undefined}
          madeAt={madeAt}
          onMade={onMade}
          name={name}
        />
      ) : (
        // Not for a moment as an ordinary note: what is above its text would move it down.
        raw !== undefined &&
        mainNoteOf._tag !== "NotKnown" && (
          <NotePage
            raw={raw}
            onRead={setRead}
            name={name}
            mainNoteOf={mainNoteOf._tag === "Of" ? mainNoteOf.task.id : undefined}
          />
        )
      )}
    </>
  );
};
