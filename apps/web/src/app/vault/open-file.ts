import type { AutosaveGroup } from "@kushi/core/core/saving/index.ts";
import type { NoteFile, NotePath, ReadNoteError, Vault } from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, ok } from "@kushi/core/lib/result/index.ts";
import type { Operation } from "@kushi/core/sync/diagnostics/index.ts";
import { vaultIn } from "../../adapters/remote-vault.ts";
import { inPhoneLayout } from "../shell/phone-layout.ts";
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
 * notes being left are written, so it reads what was just typed in them. In
 * the phone layout, where folders are moved from pages of their own and back
 * leads to the notes before them, a file no longer there that Kushi moved is
 * read where it is now (`moved`); a computer says it is not there.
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
  if (read._tag === "Err" && read.error._tag === "FileNotFound" && inPhoneLayout()) {
    for (const place of moves.placesOf(path)) {
      const there = await reading.readNote(place);
      if (there._tag === "Ok") return ok({ path: place, file: there.value, moved: true });
    }
  }
  return read._tag === "Ok" ? ok({ path, file: read.value, moved: false }) : read;
};
