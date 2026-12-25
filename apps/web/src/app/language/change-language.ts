import { type AsyncResult, fail, gen } from "@kushi/core/lib/result/index.ts";
import type { AutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { type LanguageChoice, languageOf, storeLanguageChoice } from "./language.ts";
import {
  downloadTranslations,
  type TranslationsGone,
  type TranslationsUnreachable,
} from "./translations.ts";

/** A change in the open vault could not be written, so the page is not to load again; a notice says so. */
export class ChangesNotSaved {
  readonly _tag = "ChangesNotSaved";
}

export type LanguageNotChanged = TranslationsUnreachable | TranslationsGone | ChangesNotSaved;

/**
 * Has the interface be in what `choice` comes to: its translations first,
 * then what is typed is written, and only then is the choice stored and the
 * page loaded again, as an update does. When either cannot be, nothing changes.
 */
export const changeLanguage = (
  choice: LanguageChoice,
  options: {
    readonly autosaves: AutosaveGroup;
    readonly reload: () => void;
    /** Once it aborts, nothing changes any more: the person called it off. */
    readonly signal: AbortSignal;
  },
): AsyncResult<undefined, LanguageNotChanged> =>
  gen(async function* () {
    const { autosaves, reload, signal } = options;
    const { keep } = yield* await downloadTranslations(languageOf(choice));
    await keep();
    await autosaves.flush();
    if (autosaves.pending()) return yield* fail(new ChangesNotSaved());
    if (signal.aborted) return undefined;
    storeLanguageChoice(choice);
    reload();
    return undefined;
  });
