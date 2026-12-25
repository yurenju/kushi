/** What saving a note and a canvas (白板) have in common: what is said when it does not go well, and catching up a conflict copy. */
import {
  type Clock,
  type SavedNote,
  type SaveError,
  saveNote,
} from "@kushi/core/core/saving/index.ts";
import {
  isCanvas,
  nameOf,
  type NotePath,
  splitExtension,
  type Vault,
  withoutNoteExtension,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, match, ok } from "@kushi/core/lib/result/index.ts";
import type { Recorder } from "@kushi/core/sync/diagnostics/index.ts";
import type { Notices } from "../notice/notices.ts";
import { recordingSave } from "./recording.ts";
import { sizeLabel } from "../size-text.ts";
import { sentences } from "../joining.ts";
import { commonMessages } from "../common.messages.ts";
import { savingMessages } from "./saving.messages.ts";
import { rich, t } from "../../lib/i18n/index.ts";
import { copyMark } from "./file-names.ts";

/** A file's name as notices say it: without `.md` or `.canvas`. */
const shownName = (path: NotePath): string =>
  isCanvas(path) ? splitExtension(nameOf(path))[0] : withoutNoteExtension(nameOf(path));

export const saveFailedKey = (path: NotePath) => `save-failed:${path}`;

/** Says the note was not written, and `why` when that is known, until a later try (`retry`, 再試一次) writes it. */
export const showSaveFailed = (notices: Notices, path: NotePath, retry: () => void, why?: string) =>
  notices.show({
    key: saveFailedKey(path),
    tone: "danger",
    text: sentences(t(savingMessages.notSaved, { name: shownName(path) }), why),
    actions: [{ label: t(commonMessages.tryAgain), run: retry }],
  });

/**
 * Says the note is over the vault's size limit and was not written; the
 * next change that takes it under the limit writes it. There is no 再試一次:
 * trying again would fail the same way. Its name opens it (`open`), closed
 * too, so the changes can be cut down.
 */
export const showTooLarge = (notices: Notices, path: NotePath, limit: number, open: () => void) =>
  notices.show({
    key: saveFailedKey(path),
    tone: "danger",
    text: {
      open,
      write: (link) =>
        rich(isCanvas(path) ? savingMessages.canvasTooLarge : savingMessages.noteTooLarge, {
          open: link,
          name: shownName(path),
          limit: sizeLabel(limit),
        }),
    },
  });

export const goneKey = (path: NotePath) => `gone:${path}`;

/**
 * Says the note is no longer at its path, and asks whether to put it back
 * there (存回原處) or let the changes go (關閉). With no changes to keep
 * there is only 關閉: the file was most likely renamed or moved, and
 * putting it back would leave the note twice.
 */
export const showGone = (
  notices: Notices,
  path: NotePath,
  choices: { readonly putBack: (() => void) | undefined; readonly drop: () => void },
) =>
  notices.show({
    key: goneKey(path),
    tone: "warn",
    text: t(savingMessages.gone, { name: shownName(path) }),
    actions: [
      ...(choices.putBack === undefined
        ? []
        : [{ label: t(savingMessages.putBack), run: choices.putBack }]),
      { label: t(commonMessages.close), run: choices.drop },
    ],
  });

/** Says the note now has the outside version and where the editor's text went. */
export const showKeptBoth = (notices: Notices, path: NotePath, copy: NotePath) =>
  notices.show({
    key: `kept-both:${path}`,
    tone: "info",
    text: t(savingMessages.keptBoth, { name: shownName(path), copy: shownName(copy) }),
  });

/**
 * Writes into the conflict copy `copy` what `textNow` gives, again and again
 * until no text comes in during a write, so whoever swaps the editor right
 * after loses nothing typed. Resolves to the copy as last written.
 */
export const catchUpCopy = async (
  vault: Vault,
  copy: SavedNote,
  textNow: () => string,
  { clock, recorder }: { readonly clock: Clock; readonly recorder: Recorder },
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
