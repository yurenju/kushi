import { type AsyncResult, ok } from "../../lib/result/index.ts";
import type { NotePath } from "../vault/note-path.ts";
import type { FileVersion, NoteFile, Vault, WriteNoteError } from "../vault/vault.ts";

const BOM = "﻿";

/**
 * What Kushi last read from or wrote to a note's file: the text (without
 * its BOM), whether the file starts with a BOM, and the file's version.
 * The next write is based on it.
 */
export type SavedNote = {
  readonly path: NotePath;
  readonly bom: boolean;
  readonly text: string;
  readonly version: FileVersion;
};

/**
 * A note read from its file, ready for the editor: the text to edit and
 * what the file holds. The BOM stays out of the editor, so the caret can
 * never land in front of it, and goes back in when the note is written.
 */
export const openForEditing = (
  path: NotePath,
  file: NoteFile,
): { readonly text: string; readonly saved: SavedNote } => {
  const bom = file.text.startsWith(BOM);
  const text = bom ? file.text.slice(BOM.length) : file.text;
  return { text, saved: { path, bom, text, version: file.version } };
};

/** Whether to write the editor's text, and the file's text if so. */
export type SaveDecision =
  | { readonly _tag: "Unchanged" }
  | { readonly _tag: "Write"; readonly text: string };

/** Writes only text that differs from what the file holds, with the file's BOM back in front. */
export const decideSave = (saved: SavedNote, text: string): SaveDecision =>
  text === saved.text
    ? { _tag: "Unchanged" }
    : { _tag: "Write", text: saved.bom ? BOM + text : text };

/**
 * Saves the editor's `text` over `saved`: writes it if it changed, based on
 * the version last seen, and gives what the file holds afterwards. A file
 * changed outside Kushi is not written over: the result is ChangedOutside.
 */
export const saveNote = async (
  vault: Vault,
  saved: SavedNote,
  text: string,
): AsyncResult<SavedNote, WriteNoteError> => {
  const decision = decideSave(saved, text);
  if (decision._tag === "Unchanged") return ok(saved);
  const written = await vault.writeNote(saved.path, decision.text, saved.version);
  return written._tag === "Ok" ? ok({ ...saved, text, version: written.value }) : written;
};
