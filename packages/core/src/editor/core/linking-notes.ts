import type { VaultFiles } from "../../core/links/index.ts";
import type { NotePath } from "../../core/vault/index.ts";
import { linksIn, type NoteToCheck, targetOf, withoutBom } from "./link-sources.ts";
import { parseNoteText } from "./note-text.ts";

/** Whether `text`, written at `path`, has a link to any of the files at `targets`, as `rewriteLinks` reads and resolves them. */
export const linksToAny = (
  files: VaultFiles,
  { path, text }: NoteToCheck,
  targets: ReadonlySet<NotePath>,
): boolean =>
  linksIn(parseNoteText(withoutBom(text))).some((link) => {
    const target = targetOf(files, path, link);
    return target !== undefined && targets.has(target);
  });

/**
 * The notes of `notes` that link to any of the files at `targets`, in the
 * order given: `[[ ]]`, `![[ ]]`, and standard Markdown links and images
 * (`linksToAny`). A note at one of `targets`
 * does not count, so neither do a note's links to itself nor those between
 * the notes of a folder whose files are `targets`.
 */
export const notesLinkingTo = (
  files: VaultFiles,
  notes: Iterable<NoteToCheck>,
  targets: ReadonlySet<NotePath>,
): NotePath[] =>
  [...notes].flatMap((note) =>
    !targets.has(note.path) && linksToAny(files, note, targets) ? [note.path] : [],
  );
