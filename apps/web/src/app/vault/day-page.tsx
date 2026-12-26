import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { dayNamed, fromTemplate } from "@kushi/core/core/daily-notes/index.ts";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { match } from "@kushi/core/lib/result/index.ts";
import { useOpening } from "../panes/panes.tsx";
import { offReason } from "../settings/off-reason.ts";
import { useReadSettings, useVaultSettings } from "../settings/vault-settings.ts";
import { type DailyNotePlace, dailyNotePlace, useDailyNotePlace } from "./daily-note-place.ts";
import { useDailyNoteTemplate } from "./daily-note-template.ts";
import type { BlankNote, NewNote } from "./note-editing.ts";
import type { PlaceToSay } from "./day-note-place.tsx";
import { NoteEditor } from "./note-editor.tsx";
import type { NoteNameHandle } from "./note-name.tsx";
import { useRecentNotes } from "./recent-notes.ts";
import { useSaving } from "./saving-context.ts";
import { useVaultListing } from "./vault-listing.ts";
import { t } from "../../lib/i18n/index.ts";
import { dailyNotesMessages } from "./daily-notes.messages.ts";

/** Resolves with `work`, or as soon as the page is put away. */
const untilHidden = async (work: Promise<unknown>): Promise<void> => {
  const over = new AbortController();
  const hidden = new Promise<void>((resolve) => {
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "hidden") resolve();
      },
      { signal: over.signal },
    );
  });
  await Promise.race([work, hidden]);
  over.abort();
};

/**
 * The day at `/day/<day>` with no daily note yet (每日筆記, DayPage in
 * docs/design-system.md): its tasks and an editor with its template (範本),
 * or empty, whose first save makes the note. A day that has one goes to the note's own address; so
 * does this page once it made it (`madeAt`), staying as it is there.
 */
export const DayPage = (props: {
  readonly day: Day;
  /** Whether the address is still the day's, not the note's. */
  readonly atDay: boolean;
  /** Where the note was made on this page; undefined until then. */
  readonly madeAt: NotePath | undefined;
  /** What the note is, once Kushi moved it from there: it stays in the same editor. */
  readonly moved:
    | { readonly dailyOf: Day | undefined; readonly mainNoteOf: string | undefined }
    | undefined;
  readonly onMade: (path: NotePath) => void;
  /** The name above, the note's once it is made. */
  readonly name: RefObject<NoteNameHandle | null>;
}) => {
  const { day, atDay, madeAt, moved, onMade, name } = props;
  const opening = useOpening();
  const listing = useVaultListing();
  const settings = useVaultSettings();
  const recentNotes = useRecentNotes();
  const { autosaves, openNotes } = useSaving();
  useReadSettings();
  const now = useDailyNotePlace(day);
  /** Where the day's note was as the page last could turn to it. */
  const [shown, setShown] = useState<DailyNotePlace>({ _tag: "NotKnown" });
  /** Where the editor is to make the note; undefined while there is none. */
  const [writingAt, setWritingAt] = useState<NotePath | undefined>(undefined);
  /** Whether the editor turned to a note made elsewhere: there is nothing to say of it then. */
  const [found, setFound] = useState(false);
  const [saved, setSaved] = useState(false);
  const template = useDailyNoteTemplate(saved && now._tag === "NotMade", found);
  /** What the editor started with. */
  const [start, setStart] = useState({ text: "" });
  /** What was last to say of where the note would go: once it is made, or found, that stays. */
  const [said, setSaid] = useState<PlaceToSay | undefined>(undefined);
  if (now !== said && madeAt === undefined && now._tag !== "NotKnown" && now._tag !== "There") {
    setSaid(now);
  }
  /** The editor; undefined while there is none. */
  const editor = useRef<BlankNote | undefined>(undefined);

  // Notes just left are written, and listed, first: one of this day may be what makes it, and the template one of them.
  useEffect(() => {
    let live = true;
    void autosaves
      .flush()
      .then(listing.settled)
      .then(() => {
        if (live) setSaved(true);
      });
    return () => {
      live = false;
    };
  }, [autosaves, listing]);

  // What is written is never taken from the screen: only its save finds what changed meanwhile.
  const showIfBlank = useRef<() => void>(() => undefined);
  useEffect(() => {
    showIfBlank.current = () => {
      if (!saved || madeAt !== undefined || editor.current?.isBlank() === false) return;
      if (now._tag === "There" && editor.current !== undefined) {
        // The same editor takes the note, so that there is always one to type in.
        void editor.current.show(now.path).then((shows) => {
          // The note's own page says it cannot be read.
          if (!shows) setShown(now);
        });
        return;
      }
      setShown(now);
      if (now._tag === "NotMade") {
        // The editor comes, or starts over, once there is what it starts with.
        if (template === undefined) return;
        const text = fromTemplate(template, day);
        // An editor blank again, but with what was the template before, is to start over too.
        const inEditor = editor.current?.start ?? text;
        setStart((before) => (before.text === text && inEditor === text ? before : { text }));
        setWritingAt(now.path);
        return;
      }
      // With nowhere to make it, there is an editor only for what was written before and not saved.
      setWritingAt(openNotes.unwrittenPaths().find((path) => dayNamed(path) === day));
    };
    showIfBlank.current();
  }, [saved, madeAt, now, template, day, openNotes]);
  const blankAgain = useCallback(() => showIfBlank.current(), []);

  // Written with nowhere to go, it is saved as soon as there is somewhere.
  const hasPlace = now._tag === "NotMade" || now._tag === "There";
  useEffect(() => {
    if (hasPlace && editor.current?.isBlank() === false) void autosaves.flush();
  }, [hasPlace, autosaves]);

  const there = madeAt ?? (shown._tag === "There" ? shown.path : undefined);
  useEffect(() => {
    if (!atDay || there === undefined) return;
    opening.turnInto({ kind: "file", path: there });
  }, [opening, atDay, there]);

  const place = useCallback<NewNote["place"]>(async () => {
    // Another program may have made it since the vault was listed, anywhere in
    // the folder. Put away, the page may be gone at any moment: only writing counts.
    if (document.visibilityState === "visible") await untilHidden(listing.list());
    const at = dailyNotePlace(
      day,
      settings.getSnapshot(),
      listing.files(),
      listing.folders(),
      listing.provisional(),
    );
    return match<DailyNotePlace, Awaited<ReturnType<NewNote["place"]>>>(at, {
      There: ({ path }) => ({ _tag: "At", path }),
      NotMade: ({ path }) => ({ _tag: "At", path }),
      NoFolder: ({ missing }) => ({
        _tag: "Nowhere",
        why:
          missing === undefined
            ? t(dailyNotesMessages.noFolderChosen)
            : t(dailyNotesMessages.folderNotFound, { folder: missing }),
      }),
      SettingsOff: ({ off }) => ({ _tag: "Nowhere", why: offReason(off) }),
      NotKnown: () => ({ _tag: "Nowhere", why: undefined }),
    });
  }, [day, listing, settings]);
  const made = useCallback(
    (path: NotePath, wasFound: boolean) => {
      recentNotes.opened(path);
      setFound(wasFound);
      onMade(path);
    },
    [recentNotes, onMade],
  );
  const opened = useCallback((blank: BlankNote | undefined) => {
    editor.current = blank;
  }, []);
  const newNote = useMemo(
    (): NewNote => ({ day, start: start.text, place, made, opened, blankAgain }),
    [day, start, place, made, opened, blankAgain],
  );

  const failed = useSyncExternalStore(listing.subscribeNoteListFiles, listing.failed);
  // The vault takes long to list, or cannot be: the day and its tasks do not wait for it.
  // They stay from then on, as a task may be being typed.
  const [ahead, setAhead] = useState(false);
  if (!ahead && now._tag === "NotKnown" && (failed || listing.provisional())) setAhead(true);

  if (shown._tag === "There" || (shown._tag === "NotKnown" && !ahead)) return null;
  return (
    <NoteEditor
      name={name}
      path={writingAt === undefined ? undefined : (madeAt ?? writingAt)}
      openAt={writingAt}
      mainNoteOf={moved?.mainNoteOf}
      ofDay={{
        day: moved === undefined ? day : moved.dailyOf,
        madeAt,
        said: found || moved !== undefined ? undefined : said,
        newNote,
      }}
    />
  );
};
