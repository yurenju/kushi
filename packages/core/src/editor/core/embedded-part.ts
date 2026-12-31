/** Which lines of another note an embed (嵌入) shows. */
import { type LineRange, noteBody, sectionLines } from "./excerpt.ts";
import { sectionNames } from "./note-embeds.ts";
import { lineText, type NoteText } from "./note-text.ts";

/** What an embed shows of the note it names: these lines of it, or why there are none. */
export type EmbeddedPart =
  | { readonly _tag: "Lines"; readonly range: LineRange }
  | { readonly _tag: "Empty" }
  | { readonly _tag: "NoSection" };

/** The part of `note` that `subpath` names, or all of it but its frontmatter, without the blank lines around it. */
export const embeddedPart = (note: NoteText, subpath: string): EmbeddedPart => {
  const named = sectionNames(subpath).length > 0;
  const range = named ? sectionLines(note, subpath) : noteBody(note);
  if (range === undefined) return { _tag: "NoSection" };
  let { from, to } = range;
  const isBlank = (line: number) => lineText(note, line).trim() === "";
  while (from <= to && isBlank(from)) from += 1;
  while (to > from && isBlank(to)) to -= 1;
  return from > to ? { _tag: "Empty" } : { _tag: "Lines", range: { from, to } };
};
