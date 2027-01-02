// What the trash (垃圾桶) shows of a deleted note besides its name, so that two
// of one name can be told apart. Both servers make it with this.
import { isNote, type NotePath } from "../core/vault/index.ts";
import { vaultFilesOfPaths } from "../core/links/index.ts";
import { previewOf } from "../editor/core/index.ts";

/** How much of a note is looked through for its first words: the trash may hold thousands of notes. */
export const OPENING_SCAN = 20_000;

/** More than a row of the list shows. */
const OPENING_MAX = 200;

const noFiles = vaultFilesOfPaths([]);

/**
 * The `opening` (`TrashedFile`) of the file at `path`, from its text, or the
 * first `OPENING_SCAN` characters of it.
 */
export const openingOf = (path: NotePath, text: string | undefined): string | undefined => {
  if (text === undefined || !isNote(path)) return undefined;
  const scanned = text.slice(0, OPENING_SCAN);
  const { firstLine } = previewOf(noFiles, { path, text: scanned });
  if (firstLine !== undefined)
    return Array.from(firstLine.slice(0, OPENING_MAX * 2))
      .slice(0, OPENING_MAX)
      .join("");
  // Images, say, are not words, but neither is the note blank.
  return scanned.includes("![") || scanned.length === OPENING_SCAN ? undefined : "";
};
