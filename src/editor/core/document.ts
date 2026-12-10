import { panic } from "../../lib/result/index.ts";

/** How a line ends in the raw text. Only the last line of a note has no ending. */
export type LineEnding = "\n" | "\r\n" | "";

/** One line of raw Markdown text, without its line ending. */
export type Line = { readonly text: string; readonly ending: LineEnding };

/**
 * A note as the editor holds it: the raw text split into lines, keeping each
 * line's ending so the text can be written back byte for byte. There is
 * always at least one line; text that ends with a newline has an empty last line.
 */
export type EditorDocument = { readonly lines: readonly Line[] };

/** Splits raw text into lines at LF and CRLF. A lone CR stays part of the line's text. */
export const parseDocument = (text: string): EditorDocument => {
  const lines: Line[] = [];
  let start = 0;
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", start)) {
    const crlf = i > start && text[i - 1] === "\r";
    lines.push({ text: text.slice(start, crlf ? i - 1 : i), ending: crlf ? "\r\n" : "\n" });
    start = i + 1;
  }
  lines.push({ text: text.slice(start), ending: "" });
  return { lines };
};

/** The raw text of the note, exactly as it was read plus any edits. */
export const serializeDocument = (doc: EditorDocument): string =>
  doc.lines.map((line) => line.text + line.ending).join("");

export const lineCount = (doc: EditorDocument): number => doc.lines.length;

/** Line `index`. Panics on a line that does not exist. */
export const lineAt = (doc: EditorDocument, index: number): Line =>
  doc.lines[index] ?? panic(`line ${index} is outside the note (${doc.lines.length} lines)`);

/** The text of line `index`, without its line ending. */
export const lineText = (doc: EditorDocument, index: number): string => lineAt(doc, index).text;
