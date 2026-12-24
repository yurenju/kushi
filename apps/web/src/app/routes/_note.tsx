import { createFileRoute, useMatch, useRouter } from "@tanstack/react-router";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { type Day, isDay } from "@kushi/core/core/tasks/index.ts";
import {
  type InvalidNotePath,
  isNote,
  type NoteFile,
  type NotePath,
  parseNotePath,
  type Vault,
} from "@kushi/core/core/vault/index.ts";
import type { AutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { err, gen, match, ok, type Result, unreachable } from "@kushi/core/lib/result/index.ts";
import { afterPaint } from "../vault/after-paint.ts";
import { DayPage } from "../vault/day-page.tsx";
import { type Moves, useMoves } from "../vault/moves.ts";
import { NoteEditor } from "../vault/note-editor.tsx";
import { NoteHead } from "../vault/note-head.tsx";
import type { NoteNameHandle } from "../vault/note-name.tsx";
import { useRecentNotes } from "../vault/recent-notes.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useDailyNoteDay } from "../vault/use-daily-note-day.ts";
import { useVault } from "../vault/vault-context.ts";
import { useRemoteStatus } from "../vault/remote-status.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
import { reasonLabel } from "../shell/sync-state.ts";
import type { UnsyncedFile } from "@kushi/core/sync/index.ts";
import { failureOf, fileAt, type Operation } from "@kushi/core/sync/diagnostics/index.ts";
import { remoteOf, vaultIn } from "../../adapters/remote-vault.ts";
import { sizeFor, useRecorder } from "../vault/recording.ts";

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

/**
 * Reads the note the address names, once the notes being left are written,
 * so it reads what was just typed in them. In the phone layout, where
 * folders are moved from pages of their own and back leads to the notes
 * before them, a note no longer there that Kushi moved is read where it is
 * now (`moved`); a computer says it is not there.
 */
const openNote = (
  vault: Vault,
  autosaves: AutosaveGroup,
  moves: Moves,
  raw: string,
  operation: Operation<"NoteOpened">,
) =>
  gen(async function* () {
    const path = yield* noteToOpen(raw);
    operation.step("save");
    await autosaves.flush();
    operation.step("read");
    const reading = vaultIn(vault, operation.id);
    const read = await reading.readNote(path);
    if (read._tag === "Err" && read.error._tag === "FileNotFound" && inPhoneLayout()) {
      for (const place of moves.placesOf(path)) {
        const there = await reading.readNote(place);
        if (there._tag === "Ok") return { path: place, file: there.value, moved: true };
      }
    }
    return { path, file: yield* read, moved: false };
  });

type Loaded =
  | { readonly _tag: "Loading" }
  | {
      readonly _tag: "Opened";
      readonly path: NotePath;
      readonly file: NoteFile;
      readonly onShown: () => void;
    }
  | { readonly _tag: "NotFound" }
  | { readonly _tag: "Unreadable" };

/**
 * A file the sync to the folder on this computer left out for being too
 * large, opened: it is only in that folder, and other devices do not see it.
 */
const OnlyOnThisComputer = (props: { readonly file: UnsyncedFile; readonly folder: string }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint main-hint-file">
      <h1 ref={heading} className="main-hint-name">
        {props.file.path.split("/").at(-1)}
      </h1>
      <p>
        {reasonLabel(props.file.reason)}，沒有同步到伺服器。
        <br />
        只在這台電腦上的「{props.folder}」目錄裡，別的裝置看不到。
      </p>
    </div>
  );
};

/** What the page says in the note's place when it cannot be opened: the page's heading. */
const NoNote = (props: { readonly children: string }) => {
  const heading = useHeadingFocus<HTMLHeadingElement>();
  return (
    <div className="main-hint">
      <h1 ref={heading}>{props.children}</h1>
    </div>
  );
};

/** How reading the note an address names went. */
type ReadAt = { readonly raw: string; readonly opened: boolean };

/** The note at `/n/<note path>` (ADR 0004), in the editor. */
const NotePage = (props: {
  readonly raw: string;
  /** Told as the page shows what was read, and with undefined as it is left. */
  readonly onRead: (read: ReadAt | undefined) => void;
  readonly name: RefObject<NoteNameHandle | null>;
}) => {
  const vault = useVault();
  const { autosaves } = useSaving();
  const recentNotes = useRecentNotes();
  const moves = useMoves();
  const router = useRouter();
  const remote = useRemoteStatus(vault);
  const recorder = useRecorder();
  const { startup } = Route.useRouteContext();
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
    void openNote(vault, autosaves, moves, raw, operation).then((read) => {
      if (!live) return;
      if (read._tag === "Err") {
        operation.end({ outcome: "failed", ...at, ...failureOf(read.error) });
        startup.noteShown(false);
      }
      if (read._tag === "Ok" && read.value.moved) {
        operation.end({ outcome: "moved", ...at });
        // Its own address opens it.
        void router.navigate({
          to: "/n/$",
          params: { _splat: read.value.path },
          replace: true,
        });
        return;
      }
      operation.step("render");
      const state = match(read, {
        Ok: ({ value: { path, file } }): Loaded => ({
          _tag: "Opened",
          path,
          file,
          onShown: () => {
            painted ??= afterPaint(() =>
              operation.end({
                outcome: "opened",
                path: fileAt(path, sizeFor(operation, file.text)),
                from: status === undefined ? "folder" : status.noteFrom?.(file),
              }),
            );
            startup.noteShown(true);
          },
        }),
        Err: ({ error }): Loaded =>
          match(error, {
            InvalidNotePath: () => ({ _tag: "NotFound" }),
            NotANote: () => ({ _tag: "NotFound" }),
            FileNotFound: () => ({ _tag: "NotFound" }),
            NotUtf8: () => ({ _tag: "Unreadable" }),
            VaultAccessFailed: () => ({ _tag: "Unreadable" }),
          }),
      });
      // However it was opened (the tree, a link, the quick switcher, the app loaded again).
      if (state._tag === "Opened") recentNotes.opened(state.path);
      setLoaded({ raw, state });
      onRead({ raw, opened: state._tag === "Opened" });
    });
    return () => {
      live = false;
      onRead(undefined);
      painted?.();
      // Only when it was not there yet: an operation ends once.
      operation.end({ outcome: "left", ...at });
    };
  }, [vault, autosaves, moves, router, recentNotes, raw, recorder, startup, onRead]);

  // Until this path is read, show nothing rather than the previous note.
  const state = loaded.raw === raw ? loaded.state : { _tag: "Loading" as const };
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
        />
      );
    case "NotFound": {
      const tooLarge = remote?.unsynced?.find(
        (file) => file.path === raw && file.reason._tag === "TooLarge",
      );
      if (tooLarge !== undefined && remote?.localFolder !== undefined) {
        return <OnlyOnThisComputer file={tooLarge} folder={remote.localFolder} />;
      }
      return <NoNote key={raw}>找不到筆記</NoNote>;
    }
    case "Unreadable":
      return <NoNote key={raw}>打不開這篇筆記。</NoNote>;
    default:
      return unreachable(state);
  }
};

/**
 * What `/n/…` and `/day/…` show: a note, or a day with no daily note yet.
 * One component for both addresses, so that the editor a note was made in
 * stays as it is while the address becomes the note's.
 */
const NoteOrDay = (): ReactNode => {
  const raw = useMatch({
    from: "/_note/n/$",
    shouldThrow: false,
    select: ({ params: { _splat: path = "" } }) => path,
  });
  const dayNamed = useMatch({
    from: "/_note/day/$day",
    shouldThrow: false,
    select: ({ params }) => params.day,
  });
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

  if (day !== undefined && !isDay(day)) return <NoNote key={day}>找不到筆記</NoNote>;
  if (day === undefined && raw === undefined) return null;
  const madeAt = made?.day === day ? made?.path : undefined;
  const opened = read !== undefined && read.raw === raw ? read.opened : undefined;
  // The name of a daily note does not wait for its text, for what is beside it is to stay (`NoteHead`).
  const showsName = opened ?? dailyOf !== undefined;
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
        raw !== undefined && <NotePage raw={raw} onRead={setRead} name={name} />
      )}
    </>
  );
};

export const Route = createFileRoute("/_note")({ component: NoteOrDay });
