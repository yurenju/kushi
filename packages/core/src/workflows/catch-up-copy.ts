import {
  type Clock,
  type CopyMark,
  type SavedNote,
  type SaveError,
  saveNote,
} from "../core/saving/index.ts";
import type { Vault } from "../core/vault/index.ts";
import { type AsyncResult, match, ok } from "../lib/result/index.ts";
import type { Recorder } from "../sync/diagnostics/index.ts";
import { recordingSave } from "./recording.ts";

/**
 * Writes into the conflict copy `copy` what `textNow` gives, again and again
 * until no text comes in during a write, so whoever swaps the editor right
 * after loses nothing typed. Resolves to the copy as last written.
 */
export const catchUpCopy = async (
  vault: Vault,
  copy: SavedNote,
  textNow: () => string,
  {
    clock,
    recorder,
    copyMark,
  }: { readonly clock: Clock; readonly recorder: Recorder; readonly copyMark: CopyMark },
): AsyncResult<SavedNote, SaveError> => {
  const save = recordingSave(recorder, saveNote);
  let inCopy = copy;
  while (textNow() !== inCopy.text) {
    const updated = await save(vault, inCopy, textNow(), { at: clock.now(), copyMark });
    if (updated._tag === "Err") return updated;
    // The copy changed outside too: what was typed is in a copy of it now.
    inCopy = match(updated.value, {
      Saved: ({ saved }) => saved,
      Merged: ({ saved }) => saved,
      KeptBoth: ({ copy: next }) => next,
    });
  }
  return ok(inCopy);
};
