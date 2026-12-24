/**
 * Part of a note, to be drawn by itself: the section a canvas (白板) or a
 * link names with a subpath, and the top of a note, as much as there is
 * room for.
 */
import { headingOn } from "./append.ts";
import { unreachable } from "../../lib/result/index.ts";
import { type NoteFolds, foldedCalloutAround } from "./callout-folds.ts";
import type { LineDescription } from "./line-description.ts";
import { calloutsAround, describeNoteLine, noteContextOf } from "./note-context.ts";
import { lineCount, lineText, type NoteText } from "./note-text.ts";

/** Lines `from` to `to` of a note, both included. */
export type LineRange = { readonly from: number; readonly to: number };

export const wholeNote = (note: NoteText): LineRange => ({ from: 0, to: lineCount(note) - 1 });

const BLANK = /^[ \t]*$/;

const isBlank = (note: NoteText, line: number): boolean => BLANK.test(lineText(note, line));

/** All of `note` but its frontmatter and the blank lines after it: no lines at all when it has nothing else. */
export const noteBody = (note: NoteText): LineRange => {
  const { blocks } = noteContextOf(note);
  const all = wholeNote(note);
  if (blocks[0]?.block !== "frontmatter") return all;
  let { from } = all;
  while (from <= all.to && (blocks[from]?.block === "frontmatter" || isBlank(note, from))) {
    from += 1;
  }
  return { from, to: all.to };
};

/** `range` with all of the code block, frontmatter or callout either end is in: what is drawn as one. */
const withWholeBlocks = (note: NoteText, { from, to }: LineRange): LineRange => {
  const { blocks } = noteContextOf(note);
  let [first, last] = [calloutsAround(note, from)[0]?.from ?? from, to];
  while (first > 0 && blocks[first] !== undefined && blocks[first]?.part !== "open") first -= 1;
  last = calloutsAround(note, to)[0]?.to ?? to;
  while (blocks[last] !== undefined && blocks[last]?.part !== "close") last += 1;
  return { from: first, to: last };
};

/** `range` without the blank lines it ends in. */
const withoutBlankEnd = (note: NoteText, { from, to }: LineRange): LineRange => {
  let last = to;
  while (last > from && isBlank(note, last)) last -= 1;
  return { from, to: last };
};

/**
 * A heading as a subpath names it: a link cannot hold every mark a heading
 * can, so Obsidian leaves them out of both, and looks past the case. So are
 * the spaces here, which it puts where the marks were.
 */
const headingKey = (text: string): string =>
  text
    .normalize("NFC")
    .replaceAll(/[!"#$%&()*+,.:;<=>?@^`{|}~/[\]\\\s]+/g, "")
    .toLowerCase();

/** The section of the heading named last in `names`, each of the others naming one it is under, within `within`. */
const underHeadings = (
  note: NoteText,
  names: readonly string[],
  within: LineRange,
): LineRange | undefined => {
  const [name, ...rest] = names;
  if (name === undefined) return within;
  const { blocks } = noteContextOf(note);
  const headingAt = (line: number) =>
    blocks[line] === undefined ? headingOn(lineText(note, line)) : undefined;
  for (let line = within.from; line <= within.to; line += 1) {
    const heading = headingAt(line);
    if (heading === undefined || headingKey(heading.text) !== name) continue;
    let to = line;
    while (to < within.to && (headingAt(to + 1)?.level ?? 7) > heading.level) to += 1;
    if (rest.length === 0) return { from: line, to };
    const found = underHeadings(note, rest, { from: line + 1, to });
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The ID of a block, at the end of its last line or on a line of its own after it. */
const BLOCK_ID = /(?:^|[ \t])\^([A-Za-z0-9-]+)[ \t]*$/;

/** What `line` ends in as written, a task's ID included, which is apart from the line's text. */
const blockIdOn = (note: NoteText, line: number): string | undefined => {
  if (noteContextOf(note).blocks[line] !== undefined) return undefined;
  const { text = "", taskLink = "" } = note.lines[line] ?? {};
  return BLOCK_ID.exec(text + taskLink)?.[1]?.toLowerCase();
};

/** What kind of block lines like this one make together; undefined for one that is a block by itself. */
const familyOf = ({ kind }: LineDescription): string | undefined => {
  switch (kind) {
    case "list-item":
    case "task":
    case "list-continuation":
      return "list";
    case "quote":
    case "callout-title":
      return "quote";
    case "body":
      return "body";
    case "blank":
    case "heading":
    case "divider":
    case "code-block":
    case "frontmatter":
      return undefined;
    default:
      return unreachable(kind);
  }
};

/** The lines of one kind up to `line`: a paragraph, a table, a list, a quote. */
const blockEndingAt = (note: NoteText, line: number): LineRange => {
  const family = familyOf(describeNoteLine(note, line));
  let from = line;
  if (family === undefined) return { from, to: line };
  while (from > 0 && familyOf(describeNoteLine(note, from - 1)) === family) from -= 1;
  return { from, to: line };
};

/** The list item on `line`, what goes on from it and the items under it included. */
const itemAt = (note: NoteText, line: number): LineRange | undefined => {
  let from = line;
  while (from > 0 && describeNoteLine(note, from).kind === "list-continuation") from -= 1;
  const item = describeNoteLine(note, from);
  if (item.kind !== "list-item" && item.kind !== "task") return undefined;
  const isPart = (after: LineDescription): boolean =>
    after.kind === "list-continuation" ||
    ((after.kind === "list-item" || after.kind === "task") && after.level > item.level);
  let to = from;
  while (to < lineCount(note) - 1 && isPart(describeNoteLine(note, to + 1))) to += 1;
  return { from, to };
};

const blockOf = (note: NoteText, id: string): LineRange | undefined => {
  const line = note.lines.findIndex((_, index) => blockIdOn(note, index) === id);
  if (line === -1) return undefined;
  const isAlone = /^[ \t]*\^/.test(lineText(note, line));
  if (!isAlone) return itemAt(note, line) ?? blockEndingAt(note, line);
  let last = line - 1;
  while (last >= 0 && isBlank(note, last)) last -= 1;
  return last < 0 ? undefined : blockEndingAt(note, last);
};

/**
 * The lines a subpath names, as Obsidian shows them: `#heading`, to the next
 * heading as high; `#heading#lower`, one under another; or `#^block`, the
 * block with that ID. Undefined when the note has no such place.
 */
export const sectionLines = (note: NoteText, subpath: string): LineRange | undefined => {
  if (!subpath.startsWith("#")) return undefined;
  const id = /^#\^(.+)$/.exec(subpath)?.[1];
  const names = subpath
    .split("#")
    .map(headingKey)
    .filter((name) => name !== "");
  if (id === undefined && names.length === 0) return undefined;
  const found =
    id === undefined
      ? underHeadings(note, names, wholeNote(note))
      : blockOf(note, id.trim().toLowerCase());
  return found && withWholeBlocks(note, withoutBlankEnd(note, found));
};

/**
 * The first `count` lines of `range`, not counting those a folded callout
 * hides, and the rest of the block or callout they end in: enough to fill a
 * place of that many lines, however long the note is.
 */
export const topLines = (folds: NoteFolds, range: LineRange, count: number): LineRange => {
  let left = count;
  for (let line = range.from; line <= range.to; line += 1) {
    if (foldedCalloutAround(folds, line) === undefined) left -= 1;
    if (left > 0) continue;
    const { to } = withWholeBlocks(folds.note, { from: range.from, to: line });
    return { from: range.from, to: Math.min(to, range.to) };
  }
  return range;
};
