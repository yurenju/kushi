/**
 * Taking an image out of a note (刪除圖片) and putting it back: in its turn
 * among the undo steps, or out of it, as the notice that it was deleted asks,
 * with what was typed since staying as it is.
 */
import type { Edit, EditorState, LineChange } from "./edit-intents.ts";
import { followSelection } from "./follow-change.ts";
import { outlineAt } from "./foldables.ts";
import { type History, recordEdit, type RemovalStep, undo } from "./history.ts";
import type { Embed } from "./inline.ts";
import { itemMarksOf } from "./list-editing.ts";
import { embedsOf } from "./line-description.ts";
import { describeNoteLine, noteContextOf, tableAt } from "./note-context.ts";
import { type Line, lineAt, lineCount, lineText, type NoteText } from "./note-text.ts";
import { caret, type Position } from "./selection.ts";
import { describeTableRow } from "./tables.ts";

/** An image of a note: that of the embed `index`, from 0, of those on `line`. */
export type EmbedPlace = { readonly line: number; readonly index: number };

/** The images on `line` of `note`, in the order they are written and drawn. */
export const imageEmbedsOn = (note: NoteText, line: number): readonly Embed[] => {
  if (line >= lineCount(note)) return [];
  const table = tableAt(note, line);
  return embedsOf(
    table === undefined ? describeNoteLine(note, line) : describeTableRow(note, table, line),
  );
};

const sourceOf = (note: NoteText, line: number, { from, to }: Embed): string =>
  lineText(note, line).slice(from, to);

/** Whether the item or the heading on `line` has lines of its own under it. */
const hasUnder = (note: NoteText, line: number): boolean => {
  if (line + 1 >= lineCount(note)) return false;
  const here = outlineAt(note, line);
  if (here.kind !== "item") return false;
  let below = line + 1;
  while (below + 1 < lineCount(note) && lineText(note, below).trim() === "") below += 1;
  const next = outlineAt(note, below);
  return next.kind === "item" ? next.level > here.level : next.kind === "continuation";
};

/** Where what is written on `line` starts, after the marks of a quote, an item or a heading. */
const writtenFrom = (note: NoteText, line: number): number => {
  const outline = outlineAt(note, line);
  if (outline.kind === "heading") return outline.textFrom;
  return itemMarksOf(note, line, lineText(note, line))?.contentFrom ?? 0;
};

/** Whether `line` is there for the one embed `from` to `to` alone: nothing else on it but the marks of a quote, an item or a heading. */
const isAlone = (note: NoteText, line: number, { from, to }: Embed): boolean => {
  const text = lineText(note, line);
  if (tableAt(note, line) !== undefined || noteContextOf(note).blocks[line] !== undefined) {
    return false;
  }
  if (text.slice(to).trim() !== "") return false;
  const { kind } = describeNoteLine(note, line);
  // Something to do is one still without its image.
  if (kind === "task" || hasUnder(note, line)) return false;
  return text.slice(Math.min(writtenFrom(note, line), from), from).trim() === "";
};

/** `lines` with no ending after the last of them, and one after each other. */
const ended = (lines: readonly Line[], newline: Line["ending"]): NoteText => ({
  lines:
    lines.length === 0
      ? [{ text: "", ending: "" }]
      : lines.map((line, index) => {
          const isLast = index === lines.length - 1;
          if (isLast === (line.ending === "")) return line;
          return { ...line, ending: isLast ? "" : newline };
        }),
});

/** How lines end in `note`. */
const newlineOf = (note: NoteText): Line["ending"] =>
  note.lines.find(({ ending }) => ending !== "")?.ending ?? "\n";

/** `note` without the image at `place`: its line goes with it when it is there for that alone. */
export const withoutImage = (note: NoteText, { line, index }: EmbedPlace): NoteText => {
  const embed = imageEmbedsOn(note, line)[index];
  if (embed === undefined) return note;
  if (isAlone(note, line, embed)) return ended(note.lines.toSpliced(line, 1), newlineOf(note));
  const was = lineAt(note, line);
  const { text } = was;
  // In a table, what is written beside it is in the same cell.
  const inTable = tableAt(note, line) !== undefined;
  const before = text.slice(
    inTable ? 0 : Math.min(writtenFrom(note, line), embed.from),
    embed.from,
  );
  const textBefore = before.trim() !== "" && !(inTable && before.trimEnd().endsWith("|"));
  const after = text.slice(embed.to).trim();
  const textAfter = after !== "" && !(inTable && after.startsWith("|"));
  // Of the spaces around it, one is enough, and none at either end of the text.
  const spaceBefore = text[embed.from - 1] === " ";
  const spaceAfter = text[embed.to] === " ";
  const isLast = embed.to === text.length;
  const from = textBefore && spaceBefore && (spaceAfter || isLast) ? embed.from - 1 : embed.from;
  const to = !textBefore && textAfter && spaceAfter ? embed.to + 1 : embed.to;
  const now = { ...was, text: text.slice(0, from) + text.slice(to) };
  return { lines: note.lines.with(line, now) };
};

const sameLine = (a: Line | undefined, b: Line | undefined): boolean =>
  a === b || (a?.text === b?.text && a?.ending === b?.ending && a?.taskLink === b?.taskLink);

/** The lines that differ between two notes, as one change, their endings and tasks counting. */
export const exactChange = (before: NoteText, after: NoteText): LineChange => {
  const [old, now] = [before.lines, after.lines];
  const shorter = Math.min(old.length, now.length);
  let from = 0;
  while (from < shorter && sameLine(old[from], now[from])) from += 1;
  let same = 0;
  while (same < shorter - from && sameLine(old.at(-1 - same), now.at(-1 - same))) same += 1;
  return { from, removed: old.length - same - from, inserted: now.length - same - from };
};

/**
 * Where the image that was at `place` of `asked` is in `now`, the note since:
 * the one written the same, among the lines changed since if its own is,
 * that is nearest to where it would be. Undefined when none is left there.
 */
export const imageNowAt = (
  asked: NoteText,
  place: EmbedPlace,
  now: NoteText,
): EmbedPlace | undefined => {
  const embed = imageEmbedsOn(asked, place.line)[place.index];
  if (embed === undefined) return undefined;
  if (asked === now) return place;
  const source = sourceOf(asked, place.line, embed);
  const change = exactChange(asked, now);
  const { from, removed, inserted } = change;
  if (place.line < from) return place;
  if (place.line >= from + removed) return { ...place, line: place.line + inserted - removed };
  const { focus } = followSelection(asked, now, change, caret(place.line, embed.from));
  const found = now.lines.flatMap(({ text }, line) =>
    line >= from && line < from + inserted && text.includes(source)
      ? imageEmbedsOn(now, line).flatMap((each, index) =>
          sourceOf(now, line, each) === source
            ? [
                {
                  line,
                  index,
                  far: [Math.abs(line - focus.line), Math.abs(each.from - focus.column)],
                },
              ]
            : [],
        )
      : [],
  );
  const [nearest] = found.toSorted(
    (a, b) => (a.far[0] ?? 0) - (b.far[0] ?? 0) || (a.far[1] ?? 0) - (b.far[1] ?? 0),
  );
  return nearest && { line: nearest.line, index: nearest.index };
};

/** What was taken out of a note, and where it goes back: a whole line before line `at.line`, or a piece of one at `at`. */
type TakenOut =
  | { readonly kind: "line"; readonly at: Position; readonly line: Line }
  | { readonly kind: "piece"; readonly at: Position; readonly text: string };

const takenOut = (before: NoteText, after: NoteText): TakenOut | undefined => {
  const index = before.lines.findIndex((line, each) => line.text !== after.lines[each]?.text);
  if (index === -1) return undefined;
  const was = lineAt(before, index);
  if (lineCount(before) > lineCount(after)) {
    return { kind: "line", at: { line: index, column: 0 }, line: was };
  }
  const now = lineText(after, index);
  let column = 0;
  while (column < now.length && was.text[column] === now[column]) column += 1;
  const text = was.text.slice(column, column + was.text.length - now.length);
  return { kind: "piece", at: { line: index, column }, text };
};

/** `note` with what was taken out of it back. */
const withBack = (note: NoteText, { at, ...out }: TakenOut): NoteText => {
  if (out.kind === "line") {
    return ended(note.lines.toSpliced(at.line, 0, out.line), newlineOf(note));
  }
  const line = lineAt(note, at.line);
  const text = line.text.slice(0, at.column) + out.text + line.text.slice(at.column);
  return { lines: note.lines.with(at.line, { ...line, text }) };
};

/** `position` of a note, where it is once what was taken out is back in it. */
const besideBack = ({ kind, at, ...out }: TakenOut, position: Position): Position => {
  if (kind === "line") {
    return position.line < at.line ? position : { ...position, line: position.line + 1 };
  }
  if (position.line !== at.line || position.column <= at.column) return position;
  return { ...position, column: position.column + ("text" in out ? out.text.length : 0) };
};

/** Where what was taken out goes in `after`, which `change` made of `before`. */
const movedBy = (
  out: TakenOut,
  before: NoteText,
  after: NoteText,
  change: LineChange,
): TakenOut => {
  const { at } = out;
  if (out.kind === "piece") {
    return { ...out, at: followSelection(before, after, change, caret(at.line, at.column)).focus };
  }
  const { from, removed, inserted } = change;
  if (at.line <= from) return out;
  const line =
    at.line >= from + removed
      ? at.line + inserted - removed
      : from + Math.min(at.line - from, inserted);
  return { ...out, at: { line, column: 0 } };
};

type Step = History["undo"][number];

/**
 * `step`, and then `later`, in the order they were made, as they would be had
 * the image `step` took out never gone. Also returns the note after them,
 * and where the image is put back in it.
 */
const withStepBack = (out: TakenOut, later: readonly Step[], note: NoteText) => {
  const made = new Map<NoteText, NoteText>();
  const back = (was: NoteText, where: TakenOut): NoteText => {
    const known = made.get(was) ?? withBack(was, where);
    made.set(was, known);
    return known;
  };
  let where = out;
  const steps = later.map((each): Step => {
    const next = movedBy(where, each.before.note, each.after.note, each.change);
    const state = ({ note: was, selection }: Step["before"], at: TakenOut): Step["before"] => ({
      note: back(was, at),
      selection: {
        anchor: besideBack(at, selection.anchor),
        focus: besideBack(at, selection.focus),
      },
    });
    const [before, after] = [state(each.before, where), state(each.after, next)];
    where = next;
    const change =
      each.before.note === each.after.note ? each.change : exactChange(before.note, after.note);
    return { ...each, before, after, change };
  });
  return { steps, note: back(note, where), where };
};

/**
 * `history`, of `note`, and the note, with the image its undo step `index`
 * took out back in it, and in all that was done since and can still be undone
 * or redone: as if it had never gone. Undefined when that step took out nothing.
 */
const withImageBack = (
  history: History,
  note: NoteText,
  index: number,
): { readonly history: History; readonly note: NoteText } | undefined => {
  const step = history.undo[index];
  const out = step && takenOut(step.before.note, step.after.note);
  if (out === undefined) return undefined;
  const done = withStepBack(out, history.undo.slice(index + 1), note);
  // What is undone by now goes on from the note as it is, the last undone first.
  const undone = withStepBack(done.where, history.redo.toReversed(), note);
  return {
    history: {
      undo: [...history.undo.slice(0, index), ...done.steps],
      redo: undone.steps.toReversed(),
      newestStepGrows: false,
    },
    note: done.note,
  };
};

/** The image that `step` took out of its note. */
const embedTakenBy = ({ before, after }: Step): Embed | undefined => {
  const out = takenOut(before.note, after.note);
  if (out === undefined) return undefined;
  const { line } = out.at;
  const left = out.kind === "line" ? [] : imageEmbedsOn(after.note, line);
  const were = imageEmbedsOn(before.note, line);
  return were.find((each) => {
    const same = ({ syntax, target }: Embed) => syntax === each.syntax && target === each.target;
    return were.filter(same).length > left.filter(same).length;
  });
};

/**
 * `history` without its undo step `index`, which took out the image
 * `embed` and is not to be undone any more, nor the image come back with what
 * was done before it: its file is gone.
 */
const withImageGone = (history: History, index: number, embed: Embed): History => {
  const made = new Map<NoteText, NoteText>();
  const without = (was: NoteText): NoteText => {
    const known = made.get(was);
    if (known !== undefined) return known;
    let now = was;
    for (let line = lineCount(was) - 1; line >= 0; line -= 1) {
      if (!lineText(was, line).includes("![")) continue;
      for (const [at, each] of [...imageEmbedsOn(was, line).entries()].toReversed()) {
        if (each.syntax === embed.syntax && each.target === embed.target) {
          now = withoutImage(now, { line, index: at });
        }
      }
    }
    made.set(was, now);
    return now;
  };
  const older = history.undo.slice(0, index).flatMap((step): Step[] => {
    const states = [step.before, step.after].map(({ note: was, selection }) => {
      const note = without(was);
      if (note === was) return { note, selection };
      return { note, selection: followSelection(was, note, exactChange(was, note), selection) };
    });
    const [before = step.before, after = step.after] = states;
    if (before.note === step.before.note && after.note === step.after.note) return [step];
    if (step.outside !== undefined) return [{ ...step, before, after }];
    const change = exactChange(before.note, after.note);
    const isNothing = change.removed === 0 && change.inserted === 0;
    return isNothing && step.taskLink === undefined ? [] : [{ ...step, before, after, change }];
  });
  return { ...history, undo: [...older, ...history.undo.slice(index + 1)], newestStepGrows: false };
};

/** The edit that makes `after` of `state`, its selection staying with the text around it. */
const editTo = ({ note, selection }: EditorState, after: NoteText): Edit => {
  const change = exactChange(note, after);
  return {
    state: { note: after, selection: followSelection(note, after, change, selection) },
    change,
  };
};

/** The edit that takes the image at `place` out of the note of `state`. */
export const removeImage = (state: EditorState, place: EmbedPlace): Edit =>
  editTo(state, withoutImage(state.note, place));

/** `history` with the edit `made` of `before` as the step that `step` goes with. */
export const recordRemoval = (
  history: History,
  before: EditorState,
  made: Edit,
  step: RemovalStep,
): History => {
  const { undo: steps, ...rest } = recordEdit(history, before, made, "alone", 0);
  const last = steps.at(-1);
  if (last === undefined) return history;
  return { ...rest, undo: steps.with(-1, { ...last, removal: step }) };
};

/**
 * `history`, of `note`, and the note with the image `removed` back in it,
 * taken out by the step that `step` goes with: that step undone when it is
 * the next to be, else gone from among the others, which stay. Undefined
 * when it was undone already. In a note whose history has it no more, the
 * image comes back near where it was, unless that version has it.
 */
export const imagePutBack = (
  history: History,
  note: NoteText,
  step: RemovalStep,
  removed: RemovedImage,
): { readonly history: History; readonly note: NoteText } | undefined => {
  const isIt = ({ removal }: Step) => removal === step;
  if (history.redo.some(isIt)) return undefined;
  const index = history.undo.findIndex(isIt);
  if (index !== -1 && index === history.undo.length - 1) {
    const undone = undo(history);
    return undone && { history: undone.history, note: undone.edit.state.note };
  }
  const back = withImageBack(history, note, index);
  if (back !== undefined) return back;
  if (timesIn(note, removed.source) > removed.left) return undefined;
  const before = { note, selection: caret(0, 0) };
  const edit = editTo(before, besideWhereItWas(note, removed));
  return { history: recordEdit(history, before, edit, "alone", 0), note: edit.state.note };
};

/**
 * `history` with the newest step to undo through off it, when that took out
 * an image whose file is not there (`RemovalStep`). Undefined when the step
 * can be undone as any other.
 */
export const passRemoval = (
  history: History,
): { readonly history: History; readonly waits: boolean } | undefined => {
  const step = history.undo.at(-1);
  const answer = step?.removal?.undo();
  if (step === undefined || answer === undefined || answer === "now") return undefined;
  if (answer === "waits") return { history, waits: true };
  const embed = embedTakenBy(step);
  const at = history.undo.length - 1;
  return embed && { history: withImageGone(history, at, embed), waits: false };
};

/** An image taken out of a note, for it to be put back once nothing tells where it was any more (`besideWhereItWas`). */
export type RemovedImage = {
  readonly source: string;
  readonly line: number;
  /** The text of the line before its own. */
  readonly after: string | undefined;
  /** How many others written the same the note had. */
  readonly left: number;
};

/** How many images of `note` are written as `source`. */
const timesIn = (note: NoteText, source: string): number =>
  note.lines.reduce(
    (times, { text }, line) =>
      text.includes(source)
        ? times + imageEmbedsOn(note, line).filter((e) => sourceOf(note, line, e) === source).length
        : times,
    0,
  );

export const removedImage = (
  note: NoteText,
  { line, index }: EmbedPlace,
): RemovedImage | undefined => {
  const embed = imageEmbedsOn(note, line)[index];
  if (embed === undefined) return undefined;
  const source = sourceOf(note, line, embed);
  return {
    source,
    line,
    after: line === 0 ? undefined : lineText(note, line - 1),
    left: timesIn(note, source) - 1,
  };
};

/** `note`, another version of the one `image` was taken out of, with it on a line of its own near where it was. */
const besideWhereItWas = (note: NoteText, { source, line, after }: RemovedImage): NoteText => {
  const lines = note.lines.flatMap(({ text }, index) => (text === after ? [index + 1] : []));
  const near = lines.toSorted((a, b) => Math.abs(a - line) - Math.abs(b - line))[0];
  let at = near ?? Math.min(line, lineCount(note));
  const { blocks, tables } = noteContextOf(note);
  // Not inside a code block, the frontmatter or a table, which it would break.
  const splits = (before: number) =>
    (blocks[before - 1] !== undefined && blocks[before - 1]?.part !== "close") ||
    (tables.at[before] !== undefined && tables.at[before] === tables.at[before - 1]);
  while (at > 0 && at < lineCount(note) && splits(at)) at += 1;
  return ended(
    note.lines.toSpliced(at, 0, { text: source, ending: newlineOf(note) }),
    newlineOf(note),
  );
};
