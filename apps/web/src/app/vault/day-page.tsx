import { useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { useReadSettings, useVaultSettings } from "../settings/vault-settings.ts";
import { type DailyNotePlace, dailyNotePlace, useDailyNotePlace } from "./daily-note-place.ts";
import { DayWithoutNote, NoteEditor } from "./note-editor.tsx";
import { useRecentNotes } from "./recent-notes.ts";
import { useSaving } from "./saving-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/**
 * The day at `/day/<day>` with no daily note yet (每日筆記, DayPage in
 * docs/design-system.md): its tasks and an empty editor, whose first save
 * makes the note. A day that has one goes to the note's own address; so
 * does this page once it made it (`madeAt`), staying as it is there.
 */
export const DayPage = (props: {
  readonly day: Day;
  /** Whether the address is still the day's, not the note's. */
  readonly atDay: boolean;
  /** Where the note was made on this page; undefined until then. */
  readonly madeAt: NotePath | undefined;
  readonly onMade: (path: NotePath) => void;
}) => {
  const { day, atDay, madeAt, onMade } = props;
  const router = useRouter();
  const listing = useVaultListing();
  const settings = useVaultSettings();
  const recentNotes = useRecentNotes();
  const { autosaves, openNotes } = useSaving();
  useReadSettings();
  const now = useDailyNotePlace(day);
  const [shown, setShown] = useState<DailyNotePlace>({ _tag: "NotKnown" });
  /** Whether nothing is written in the editor, nor being composed; so too while there is none. */
  const isBlank = useRef<() => boolean>(() => true);

  // A note of this day just left is written, and listed, first: it may be what makes it.
  const [saved, setSaved] = useState(false);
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
      if (!saved || madeAt !== undefined || !isBlank.current()) return;
      // Ready to be typed in, it is still so with the note that takes its place.
      if (now._tag === "There" && document.activeElement?.closest(".note-text-host")) {
        openNotes.focusOnceOpen(now.path);
      }
      setShown(now);
    };
    showIfBlank.current();
  }, [saved, madeAt, now, openNotes]);
  const blankAgain = useCallback(() => showIfBlank.current(), []);

  const there = madeAt ?? (shown._tag === "There" ? shown.path : undefined);
  useEffect(() => {
    if (!atDay || there === undefined) return;
    // On the way to another page already, only not on screen yet: that is where the person wants to be.
    if (router.latestLocation.pathname !== `/day/${day}`) return;
    void router.navigate({
      to: "/n/$",
      params: { _splat: there },
      replace: true,
      resetScroll: false,
    });
  }, [router, atDay, day, there]);

  const place = useCallback(async () => {
    // Another program may have made it since the vault was listed, anywhere in
    // the folder. Put away, the page may be gone at any moment: only writing counts.
    if (document.visibilityState === "visible") await listing.list();
    const at = dailyNotePlace(day, settings.getSnapshot(), listing.files(), listing.folders());
    return at._tag === "There" || at._tag === "NotMade"
      ? { _tag: "At" as const, path: at.path }
      : { _tag: "Nowhere" as const, why: "找不到放每日筆記的目錄。" };
  }, [day, listing, settings]);
  const made = useCallback(
    (path: NotePath) => {
      recentNotes.opened(path);
      onMade(path);
    },
    [recentNotes, onMade],
  );
  const opened = useCallback((blank: () => boolean) => {
    isBlank.current = blank;
  }, []);

  switch (shown._tag) {
    case "NotKnown":
    case "There":
      return null;
    case "NotMade":
      return (
        <NoteEditor
          key={shown.path}
          path={shown.path}
          ofDay={{ day, madeAt, place, made, opened, blankAgain }}
        />
      );
    case "NoFolder":
    case "SettingsOff":
      return <DayWithoutNote day={day} />;
    default:
      return unreachable(shown);
  }
};
