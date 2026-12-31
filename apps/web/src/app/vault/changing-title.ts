/** Changing the title of a note (筆記標題) where it is listed, open or not. */
import {
  type NotePath,
  type ReadNoteError,
  retryingChangedOutside,
  type Vault,
  VaultAccessFailed,
  type WriteNoteError,
} from "@kushi/core/core/vault/index.ts";
import { withNoteTitle } from "@kushi/core/editor/core/index.ts";
import { type AsyncResult, err, fail, gen, ok } from "@kushi/core/lib/result/index.ts";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { NoteTitles } from "./note-titles.ts";
import type { OpenNotes } from "./open-notes.ts";
import type { VaultListing } from "./vault-listing.ts";

/** How many times it is written when the note keeps changing outside in between. */
const WRITE_TRIES = 3;

/** How changing it can fail; `VaultAccessFailed` too while what was typed in the note before could not be written yet. */
export type ChangeTitleError = ReadNoteError | WriteNoteError;

/**
 * Has the property `title` of the note at `path` say `title`: in the editor
 * when it is open, where undoing takes it back; else in its file, read
 * just now, and again if it changes before that is written, so nothing
 * written meanwhile is lost. A note that has no title any more is left alone,
 * which is told as `VaultAccessFailed`.
 */
export const changeNoteTitle = async (
  on: {
    readonly vault: Pick<Vault, "readNote" | "writeNote">;
    readonly openNotes: Pick<OpenNotes, "get" | "hasUnwritten">;
    readonly listing: Pick<VaultListing, "written">;
    readonly clock: Pick<Clock, "now">;
    readonly titles: Pick<NoteTitles, "noteRead" | "titling">;
  },
  path: NotePath,
  title: string,
): AsyncResult<void, ChangeTitleError> => {
  const { vault, openNotes, listing, clock, titles } = on;
  /** Changes it in the editor; false when it is not open. */
  const inEditor = (): boolean => {
    const edit = openNotes.get(path)?.editTitle();
    edit?.set(title);
    edit?.end();
    return edit !== undefined;
  };
  if (inEditor()) return ok(undefined);
  // What was typed there is to be written over what the file says now: written under it, both would be kept.
  if (openNotes.hasUnwritten(path)) return err(new VaultAccessFailed("changes not written yet"));
  const { done, putBack } = titles.titling(path, title);
  const changed = await retryingChangedOutside(WRITE_TRIES, () =>
    gen(async function* () {
      const read = yield* await vault.readNote(path);
      // Opened meanwhile.
      if (inEditor()) return undefined;
      const text = withNoteTitle(read.text, title);
      if (text === undefined) return yield* fail(new VaultAccessFailed("it has no title now"));
      if (text === read.text) return { text: read.text, written: undefined };
      return { text, written: yield* await vault.writeNote(path, text, read.version) };
    }),
  );
  if (changed._tag === "Err") {
    putBack();
    return changed;
  }
  if (changed.value !== undefined) {
    const { text, written } = changed.value;
    // Not every vault says when it wrote it.
    if (written !== undefined) {
      listing.written(path, written.modifiedAt ?? clock.now().getTime(), written);
    }
    titles.noteRead(path, text);
  }
  done();
  return ok(undefined);
};
