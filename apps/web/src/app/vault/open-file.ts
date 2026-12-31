import type { AutosaveGroup } from "@kushi/core/core/saving/index.ts";
import type { NoteFile, NotePath, ReadNoteError, Vault } from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, ok } from "@kushi/core/lib/result/index.ts";
import type { Operation } from "@kushi/core/sync/diagnostics/index.ts";
import { vaultIn } from "@kushi/core/sync/remote-sync.ts";
import type { Moves } from "./moves.ts";

/** A file as an address opens it. */
export type OpenedFile = {
  readonly path: NotePath;
  readonly file: NoteFile;
  /** Kushi had moved it: `path` is where it is now, not what the address names. */
  readonly moved: boolean;
};

/**
 * Reads the note or the canvas at `path`, which an address names, once the
 * notes being left are written, so it reads what was just typed in them. A
 * file no longer there that Kushi moved is read where it is now (`moved`):
 * going back leads to pages from before it was, in any pane (窗格).
 */
export const openFile = async (
  vault: Vault,
  autosaves: AutosaveGroup,
  moves: Moves,
  path: NotePath,
  operation: Operation<"NoteOpened">,
): AsyncResult<OpenedFile, ReadNoteError> => {
  operation.step("save");
  await autosaves.flush();
  operation.step("read");
  const reading = vaultIn(vault, operation.id);
  const read = await reading.readNote(path);
  if (read._tag === "Err" && read.error._tag === "FileNotFound") {
    for (const place of moves.placesOf(path)) {
      const there = await reading.readNote(place);
      if (there._tag === "Ok") return ok({ path: place, file: there.value, moved: true });
    }
  }
  return read._tag === "Ok" ? ok({ path, file: read.value, moved: false }) : read;
};
