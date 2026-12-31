/**
 * The title of a note (筆記標題) as the note itself has it: its property
 * `title`, when that is one line of text. What a note is called where it is
 * shown is the app's to put together, which knows of main notes and daily
 * notes too.
 */
import { textValue } from "../../core/publishing/index.ts";
import { type Replacement, withReplacements } from "./link-rewrite.ts";
import { BOM, withoutBom } from "./link-sources.ts";
import { type NoteText, parseNoteText, serializeNoteText } from "./note-text.ts";
import { propertiesOf } from "./properties.ts";

/** Where the title of a note is, and what it says. */
type WrittenTitle = {
  readonly title: string;
  readonly line: number;
  readonly from: number;
  readonly to: number;
};

const writtenTitle = (note: NoteText): WrittenTitle | undefined => {
  const property = propertiesOf(note)?.find(({ name }) => name === "title");
  const value = property?.value?.list === false ? property.value.values[0] : undefined;
  // `null` is YAML for nothing, as `~` is.
  const title = value === undefined || /^null$/i.test(value.yaml) ? "" : value.text.trim();
  if (property === undefined || value === undefined || title === "" || /[\r\n]/.test(title)) {
    return undefined;
  }
  // One value is always on the line of its name, after it and its colon.
  const text = note.lines[property.from]?.text ?? "";
  const name = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^:])*:/.exec(text)?.[0].length ?? 0;
  const from = text.indexOf(value.yaml, name);
  return { title, line: property.from, from, to: from + value.yaml.length };
};

/** The title of `note`, its BOM left out; undefined when it has none. */
export const noteTitleIn = (note: NoteText): string | undefined => writtenTitle(note)?.title;

/** The frontmatter at the top of `text`, and nothing below it; "" when it has none. */
const frontmatterOf = (text: string): string => {
  const top = withoutBom(text);
  if (!top.startsWith("---")) return "";
  const close = /\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(top);
  return close === null ? "" : top.slice(0, close.index + close[0].length);
};

/** The title of the note whose text is `text`, only its frontmatter being read; undefined when it has none. */
export const noteTitleOf = (text: string): string | undefined =>
  noteTitleIn(parseNoteText(frontmatterOf(text)));

/** What has `note` say `title` in place of the title it has, and nothing else change; undefined when it has none. */
export const titleReplacement = (note: NoteText, title: string): Replacement | undefined => {
  const written = writtenTitle(note);
  if (written === undefined) return undefined;
  const { line, from, to } = written;
  return { line, from, to, text: textValue(title).yaml };
};

/** `text`, a note's, with `title` in place of the title it has; undefined when it has none. */
export const withNoteTitle = (text: string, title: string): string | undefined => {
  const note = parseNoteText(withoutBom(text));
  const replacement = titleReplacement(note, title);
  if (replacement === undefined) return undefined;
  const bom = text.startsWith(BOM) ? BOM : "";
  return bom + serializeNoteText(withReplacements(note, [replacement]));
};

/** What was typed or pasted as a title, as it is kept: one line, without the spaces around it. */
export const cleanNoteTitle = (typed: string): string =>
  typed.replaceAll(/\s*[\r\n]\s*/g, " ").trim();
