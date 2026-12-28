import { createState, type EditorState } from "./edit-intents.ts";
import { serializeNoteText } from "./note-text.ts";
import type { Position } from "./selection.ts";

/** Where `mark` is in `lines`, and `lines` without it. */
const taken = (text: string, mark: string): { text: string; at: Position | undefined } => {
  const lines = text.split("\n");
  const line = lines.findIndex((each) => each.includes(mark));
  if (line === -1) return { text, at: undefined };
  return {
    text: text.replace(mark, ""),
    at: { line, column: lines[line]?.indexOf(mark) ?? 0 },
  };
};

/**
 * The state `text` shows: `‸` is the caret, `«` the selection's other end.
 * `+2‸` at the end of a row is the caret in the second cell the row does not
 * have written.
 */
export const stateShown = (text: string): EditorState => {
  const [, beyond] = /\+(\d)‸/.exec(text) ?? [];
  const focus = taken(text.replace(/\+\d‸/, "‸"), "‸");
  const anchor = taken(focus.text, "«");
  const at = focus.at ?? { line: 0, column: 0 };
  // The mark of the anchor, before the caret on its line, is a column of it no more.
  const shift = anchor.at?.line === at.line && anchor.at.column < at.column ? 1 : 0;
  const caret: Position = {
    line: at.line,
    column: at.column - shift,
    ...(beyond === undefined ? {} : { beyond: Number(beyond) }),
  };
  return createState(anchor.text, { anchor: anchor.at ?? caret, focus: caret });
};

/** `state` as `stateShown` takes it, for a collapsed selection. */
export const shown = ({ note, selection: { focus } }: EditorState): string =>
  serializeNoteText({
    lines: note.lines.map((line, index) =>
      index === focus.line
        ? {
            ...line,
            text: `${line.text.slice(0, focus.column)}${focus.beyond === undefined ? "" : `+${focus.beyond}`}‸${line.text.slice(focus.column)}`,
          }
        : line,
    ),
  });
