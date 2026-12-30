/**
 * The links of images placed in a note before they are stored: where they go,
 * and what becomes of them once the images are stored under another name, or
 * could not be.
 */
import type { Edit, EditorState, LineChange } from "./edit-intents.ts";
import { changesText, type History } from "./history.ts";
import { itemMarksOf } from "./list-editing.ts";
import { describeNoteLine, noteContextOf, tableAt } from "./note-context.ts";
import { type Line, lineAt, lineCount, lineText, type NoteText } from "./note-text.ts";
import type { Position } from "./selection.ts";
import { type CellPlace, cellAt, placeInTables } from "./table-cells.ts";
import type { Table } from "./tables.ts";

/** Where images put at some place of a note go. */
export type ImagePlace =
  /** In a cell of a table, after what is in it. */
  | { readonly kind: "cell"; readonly place: CellPlace }
  /**
   * At the end of `line`, which has nothing on it but its marks (`on`), or on
   * lines of their own right after it. Every line but `line` starts with
   * `prefix`: the marks of the quote, or the indent of the list item, it is in.
   */
  | { readonly kind: "line"; readonly line: number; readonly on: boolean; readonly prefix: string };

/** The line that closes the block `line` is in. */
const lastOfBlock = (note: NoteText, line: number): number | undefined => {
  const { blocks } = noteContextOf(note);
  if (blocks[line] === undefined) return undefined;
  const close = blocks.findIndex((block, index) => index >= line && block?.part === "close");
  return close === -1 ? undefined : close;
};

/**
 * Where images put at `position` go: every one on a line of its own, that is
 * the line there if it is empty, else after it. Never into a code block, the
 * frontmatter or the source of a table, which it would break. `tables` are
 * those drawn as tables.
 */
export const imagePlaceAt = (
  note: NoteText,
  tables: readonly Table[],
  position: Position,
): ImagePlace => {
  const place = cellAt(note, tables, placeInTables(note, tables, position));
  if (place !== undefined) return { kind: "cell", place };
  const { line } = position;
  const after = lastOfBlock(note, line);
  if (after !== undefined) {
    // One in a list item is indented as far as the item's text.
    const [indent = ""] = /^[ \t]*/.exec(lineText(note, after)) ?? [];
    return { kind: "line", line: after, on: false, prefix: indent };
  }
  const table = tableAt(note, line);
  const last = table?.to ?? line;
  const text = lineText(note, last);
  if (describeNoteLine(note, last).kind === "blank") {
    return { kind: "line", line: last, on: true, prefix: text };
  }
  const marks = itemMarksOf(note, last, text);
  return {
    kind: "line",
    line: last,
    on: marks !== undefined && text.slice(marks.contentFrom).trim() === "",
    prefix: marks?.breakIndent ?? marks?.nextItem ?? "",
  };
};

/** What becomes of an image's link: what is between its `[[` and `]]` changes `to`, or it goes. */
export type ImageLinkFate =
  | { readonly to: string }
  /** `keepsLine`: the line it is alone on was there before it. */
  | { readonly gone: true; readonly keepsLine: boolean };

/** The links to change, by what is between their `[[` and `]]`. */
export type ImageLinkFates = ReadonlyMap<string, ImageLinkFate>;

const escaped = (text: string): string => text.replaceAll(/[\\^$.*+?()[\]{}|]/g, String.raw`\$&`);

/** A piece of a line that goes, and what comes instead. */
type Cut = { readonly from: number; readonly to: number; readonly text: string };

const cutsIn = (text: string, links: RegExp, fates: ImageLinkFates): readonly Cut[] =>
  Array.from(text.matchAll(links)).flatMap((match): Cut[] => {
    const [whole, mark = "", target = "", close = ""] = match;
    const fate = fates.get(target);
    if (fate === undefined) return [];
    const from = match.index;
    const to = from + whole.length;
    if ("to" in fate) {
      return [{ from: from + mark.length + 2, to: to - close.length, text: fate.to }];
    }
    // Only one still as it was put in: with a size, or without its `!`, somebody made it theirs.
    if (mark === "" || close === "") return [];
    // Of the spaces around it, one is enough.
    const spaced = text[from - 1] === " " && text[to] === " ";
    return [{ from: spaced ? from - 1 : from, to, text: "" }];
  });

const withCuts = (text: string, cuts: readonly Cut[]): string =>
  cuts.reduceRight((now, cut) => now.slice(0, cut.from) + cut.text + now.slice(cut.to), text);

const columnAfter = (cuts: readonly Cut[], column: number): number =>
  cuts.reduce((at, { from, to, text }) => {
    if (column <= from) return at;
    // In what was replaced: after what came instead.
    return at + text.length - (Math.min(column, to) - from);
  }, column);

/** A line with its links changed; not `kept` when nothing is left of it. */
type RewrittenLine = { readonly line: Line; readonly cuts: readonly Cut[]; readonly kept: boolean };

type RewrittenNote = {
  readonly note: NoteText;
  /** The rewritten lines, by where they were. */
  readonly lines: readonly (RewrittenLine | undefined)[];
  readonly goneBefore: (line: number) => number;
};

const QUOTE_MARKS_ONLY = /^[ \t>]*$/;

/** Rewrites notes, each line and each note once, however many undo steps have it. */
const rewriterOf = (fates: ImageLinkFates) => {
  const targets = [...fates.keys()].map(escaped).join("|");
  const links = new RegExp(String.raw`(!?)\[\[(${targets})(\]\]|(?=\\?\||#))`, "g");
  const ofLines = new Map<Line, RewrittenLine | undefined>();
  const ofNotes = new Map<NoteText, RewrittenNote>();

  const rewriteLine = (line: Line): RewrittenLine | undefined => {
    if (ofLines.has(line)) return ofLines.get(line);
    const cuts = line.text.includes("[[") ? cutsIn(line.text, links, fates) : [];
    const text = withCuts(line.text, cuts);
    const goes = [...line.text.matchAll(links)].some(([, , target = ""]) => {
      const fate = fates.get(target);
      return fate !== undefined && "gone" in fate && !fate.keepsLine;
    });
    const rewritten =
      cuts.length === 0
        ? undefined
        : { line: { ...line, text }, cuts, kept: !(goes && QUOTE_MARKS_ONLY.test(text)) };
    ofLines.set(line, rewritten);
    return rewritten;
  };

  const rewriteNote = (note: NoteText): RewrittenNote => {
    const known = ofNotes.get(note);
    if (known !== undefined) return known;
    const lines = note.lines.map(rewriteLine);
    const gone = lines.flatMap((line, index) => (line?.kept === false ? [index] : []));
    const now: Line[] = [];
    for (const [index, line] of note.lines.entries()) {
      const rewritten = lines[index];
      if (rewritten?.kept !== false) {
        now.push(rewritten?.line ?? line);
        continue;
      }
      // As if it had never come: the line before it ends as it does.
      const before = now.at(-1);
      if (before !== undefined && before.ending !== line.ending) {
        now[now.length - 1] = { ...before, ending: line.ending };
      }
    }
    const rewritten: RewrittenNote = {
      note: lines.every((line) => line === undefined)
        ? note
        : { lines: now.length === 0 ? [{ text: "", ending: "" }] : now },
      lines,
      goneBefore: (line) => gone.filter((each) => each < line).length,
    };
    ofNotes.set(note, rewritten);
    return rewritten;
  };

  const positionAfter = (
    { note, lines, goneBefore }: RewrittenNote,
    { line, column }: Position,
  ): Position => {
    const to = line - goneBefore(line);
    const rewritten = lines[line];
    if (rewritten?.kept !== false) {
      return { line: to, column: columnAfter(rewritten?.cuts ?? [], column) };
    }
    return to === 0
      ? { line: 0, column: 0 }
      : { line: to - 1, column: lineAt(note, to - 1).text.length };
  };

  const rewriteState = ({ note, selection }: EditorState): EditorState => {
    const rewritten = rewriteNote(note);
    if (rewritten.note === note) return { note, selection };
    return {
      note: rewritten.note,
      selection: {
        anchor: positionAfter(rewritten, selection.anchor),
        focus: positionAfter(rewritten, selection.focus),
      },
    };
  };

  return { rewriteNote, rewriteState };
};

type Rewriter = ReturnType<typeof rewriterOf>;

/** `change`, made of `before` to get `after`, between the two as they are rewritten. */
const changeAfter = (
  { rewriteNote }: Rewriter,
  before: NoteText,
  after: NoteText,
  { from, removed, inserted }: LineChange,
): LineChange => {
  const { goneBefore: goneOfOld } = rewriteNote(before);
  const { goneBefore: goneOfNew } = rewriteNote(after);
  // The line before the change can have another ending now, when the one after it went.
  const start = Math.max(0, from - goneOfOld(from) - 1);
  return {
    from: start,
    removed: from + removed - goneOfOld(from + removed) - start,
    inserted: from + inserted - goneOfNew(from + inserted) - start,
  };
};

/**
 * What changes the links of `fates` in a note and in every state its undo
 * history goes back or forward to, so that undoing brings no link back that
 * leads nowhere. No undo step of its own; one that only put in links that
 * are gone goes too.
 */
export const imageLinkRewriter = (fates: ImageLinkFates) => {
  const rewriter = rewriterOf(fates);
  const stepAfter = (step: History["undo"][number]): History["undo"] => {
    const { before, after, change } = step;
    const now = {
      ...step,
      before: rewriter.rewriteState(before),
      after: rewriter.rewriteState(after),
    };
    if (now.before.note === before.note && now.after.note === after.note) return [step];
    const between = changeAfter(rewriter, before.note, after.note, change);
    const edit = {
      state: now.after,
      change: between,
      ...(step.taskLink === undefined ? {} : { taskLink: step.taskLink }),
    };
    return changesText(now.before, edit) ? [{ ...now, change: between }] : [];
  };
  return {
    edit: (state: EditorState): Edit => {
      const { lines } = rewriter.rewriteNote(state.note);
      const touched = lines.flatMap((line, index) => (line === undefined ? [] : [index]));
      const from = Math.max(0, Math.min(...touched) - 1);
      const removed = touched.length === 0 ? 0 : Math.max(...touched) + 1 - from;
      const now = rewriter.rewriteState(state);
      return {
        state: now,
        change:
          touched.length === 0
            ? { from: 0, removed: 0, inserted: 0 }
            : {
                from,
                removed,
                inserted: removed + lineCount(now.note) - lineCount(state.note),
              },
      };
    },
    history: ({ undo, redo, newestStepGrows }: History): History => ({
      undo: undo.flatMap(stepAfter),
      redo: redo.flatMap(stepAfter),
      newestStepGrows,
    }),
  };
};
