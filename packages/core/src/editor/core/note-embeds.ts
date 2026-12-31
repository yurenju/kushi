/**
 * Another note, or a part of it, shown in a note (嵌入): `![[note]]` alone
 * on its line. Anywhere else it is a link (`InternalLink.embed`).
 */
import { type LineRange, noteBody, sectionLines } from "./excerpt.ts";
import type { InternalLink } from "./inline.ts";
import { describeNoteLine } from "./note-context.ts";
import { lineText, type NoteText } from "./note-text.ts";

export type NoteEmbed = {
  /** What names the note, for a link resolver; empty for the note it is in. */
  readonly target: string;
  /** The part of it shown, from its first `#` (see `sectionLines`); empty for all of it. */
  readonly subpath: string;
  /** How the line reads as a link. */
  readonly link: InternalLink;
};

/** The note embedded on line `line` of `note`: undefined when there is none, or something is beside it. */
export const noteEmbedAt = (note: NoteText, line: number): NoteEmbed | undefined => {
  const text = lineText(note, line);
  // Most lines are told apart without describing them.
  if (!/^ ?!\[\[/.test(text)) return undefined;
  const { kind, spans } = describeNoteLine(note, line);
  if (kind !== "body") return undefined;
  const link = spans.find((span) => span.link !== undefined)?.link;
  if (link?.kind !== "internal" || link.embed !== true) return undefined;
  if (text.slice(link.from, link.to) !== text.trim()) return undefined;
  const { file, destination } = link;
  return {
    target: text.slice(file.from, file.to),
    subpath: text.slice(file.to, destination.to).replace(/\\?$/, ""),
    link,
  };
};

/** The headings a subpath names, one under another, or its block, each as written. */
export const sectionNames = (subpath: string): readonly string[] =>
  subpath
    .split("#")
    .map((name) => name.trim())
    .filter((name) => name !== "");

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
