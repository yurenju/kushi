/**
 * Another note, or a part of it, shown in a note (嵌入): `![[note]]` alone
 * on its line. Anywhere else it is a link (`InternalLink.embed`).
 */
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
  if (!/^\s*!\[\[/.test(text)) return undefined;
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
