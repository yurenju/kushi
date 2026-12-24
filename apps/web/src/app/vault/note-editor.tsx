import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { weekdayOf } from "@kushi/core/core/tasks/index.ts";
import type { NoteFile, NotePath } from "@kushi/core/core/vault/index.ts";
import { useNotices } from "../notice/notices.ts";
import { DailyTasks } from "../tasks/daily-tasks.tsx";
import { useComingBack } from "./coming-back.ts";
import { editAndSave } from "./note-editing.ts";
import { NoteName, type NoteNameHandle } from "./note-name.tsx";
import { useRecorder } from "./recording.ts";
import { useSaving } from "./saving-context.ts";
import { useDailyNoteDay } from "./use-daily-note-day.ts";
import { useVault } from "./vault-context.ts";
import { useVaultListing } from "./vault-listing.ts";

/** The editor on a note, saving as it is edited; another note needs a new key. */
export const NoteEditor = (props: {
  readonly path: NotePath;
  readonly file: NoteFile;
  /** Called once the note can be typed in. */
  readonly onShown: () => void;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const name = useRef<NoteNameHandle>(null);
  const vault = useVault();
  const { autosaves, clock, openNotes } = useSaving();
  const notices = useNotices();
  const listing = useVaultListing();
  const comingBack = useComingBack();
  const router = useRouter();
  const recorder = useRecorder();
  const { path, file, onShown } = props;
  const dailyOf = useDailyNoteDay(path);
  useEffect(() => {
    if (host.current === null) return undefined;
    const close = editAndSave(
      host.current,
      { vault, path, file },
      {
        autosaves,
        clock,
        notices,
        relistVault: () => void listing.list(),
        noteWritten: (at, version, modifiedAt = clock.now().getTime()) =>
          listing.written(at, modifiedAt, version),
        linkFiles: { current: listing.files, onChange: listing.subscribe },
        checkOnComingBack: comingBack.checkNote,
        leave: () => void router.navigate({ to: "/" }),
        open: (at) => void router.navigate({ to: "/n/$", params: { _splat: at } }),
        openNotes,
        addOpenNote: openNotes.add,
        focusNoteName: () => name.current?.focusAtEnd() ?? false,
        recorder,
      },
    );
    onShown();
    return close;
  }, [
    vault,
    path,
    file,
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
  return (
    <>
      <NoteName
        ref={name}
        path={path}
        weekday={dailyOf === undefined ? undefined : weekdayOf(dailyOf)}
      />
      {dailyOf !== undefined && <DailyTasks day={dailyOf} clock={clock} />}
      <div ref={host} className="note-text-host" />
    </>
  );
};
