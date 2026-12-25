import { describe, expect, test } from "vitest";
import { vaultFilesOfPaths } from "../../core/links/index.ts";
import { childPath } from "../../core/vault/index.ts";
import { applyEditIntent, createState, type EditorState, selectedText } from "./edit-intents.ts";
import { emptyHistory, recordEdit, redo, undo } from "./history.ts";
import { lineText, serializeNoteText } from "./note-text.ts";
import { caret, type Selection } from "./selection.ts";
import {
  linesFinished,
  linkTask,
  setTaskLines,
  taskLinesOf,
  taskIdOfLine,
  withLineReplaced,
  withTaskLinesSet,
} from "./task-lines.ts";
import { previewOf } from "./preview.ts";

const at = (text: string, selection: Selection = caret(0, 0)) => createState(text, selection);
const range = (line: number, from: number, to: number, endLine = line): Selection => ({
  anchor: { line, column: from },
  focus: { line: endLine, column: to },
});
const textOf = ({ note }: EditorState) => serializeNoteText(note);
const shown = ({ note }: EditorState) => note.lines.map(({ text }) => text);

describe("reading", () => {
  test.each([
    ["an open one", "- [ ] 買票 ^t-a1", "- [ ] 買票"],
    ["a done one, numbered", "1. [x] 買票 ^t-a1", "1. [x] 買票"],
    ["one in a quote, indented", ">   - [-] 買票 ^t-a1", ">   - [-] 買票"],
    ["one with no title", "- [ ] ^t-a1", "- [ ]"],
    ["one with spaces after the ID", "- [ ] 買票 ^t-a1  ", "- [ ] 買票"],
  ])("%s keeps its ID apart from its text", (_, raw, text) => {
    const state = at(raw);
    expect(shown(state)).toEqual([text]);
    expect(taskIdOfLine(state.note, 0)).toBe("t-a1");
    expect(textOf(state)).toBe(raw);
  });

  test.each([
    ["a plain list item", "- 買票 ^t-a1"],
    ["a paragraph", "買票 ^t-a1"],
    ["another kind of block ID", "- [ ] 買票 ^abc"],
    ["an ID in the middle", "- [ ] 買票 ^t-a1 了"],
    ["an ID with no space before it", "- [ ] 買票^t-a1"],
  ])("%s is shown as written", (_, raw) => {
    const state = at(raw);
    expect(shown(state)).toEqual([raw]);
    expect(taskIdOfLine(state.note, 0)).toBeUndefined();
  });

  test("a line in a code block is shown as written", () => {
    const raw = "```\n- [ ] 買票 ^t-a1\n```\n- [ ] 訂房 ^t-b2\r\n";
    const state = at(raw);
    expect(shown(state)).toEqual(["```", "- [ ] 買票 ^t-a1", "```", "- [ ] 訂房", ""]);
    expect(textOf(state)).toBe(raw);
  });

  test("a preview leaves the ID out", () => {
    expect(
      previewOf(vaultFilesOfPaths([]), {
        path: childPath(undefined, "甲.md"),
        text: "- [ ] 買票 ^t-a1\n",
      }).firstLine,
    ).toBe("買票");
  });
});

describe("editing", () => {
  const raw = "- [ ] 買票 ^t-a1";
  test.each<[string, string, Selection, Parameters<typeof applyEditIntent>[1], string]>([
    [
      "typing at the end",
      raw,
      caret(0, 8),
      { _tag: "InsertText", text: "去" },
      "- [ ] 買票去 ^t-a1",
    ],
    ["Backspace at the end", raw, caret(0, 8), { _tag: "DeleteBackward" }, "- [ ] 買 ^t-a1"],
    ["the title deleted", raw, range(0, 6, 8), { _tag: "DeleteSelection" }, "- [ ]  ^t-a1"],
    ["the whole line deleted", raw, range(0, 0, 8), { _tag: "DeleteSelection" }, ""],
    ["the box deleted", raw, range(0, 2, 6), { _tag: "DeleteSelection" }, "- 買票"],
    ["checking it", raw, caret(0, 0), { _tag: "ToggleTask", line: 0 }, "- [x] 買票 ^t-a1"],
    ["indenting it", raw, caret(0, 8), { _tag: "IndentItem" }, "  - [ ] 買票 ^t-a1"],
    [
      "Enter in the middle leaves the ID on the first line",
      raw,
      caret(0, 7),
      { _tag: "InsertLineBreak" },
      "- [ ] 買 ^t-a1\n- [ ] 票",
    ],
    ["Enter at the end", raw, caret(0, 8), { _tag: "InsertLineBreak" }, "- [ ] 買票 ^t-a1\n- [ ] "],
    [
      "Enter before the title sends the ID down with it",
      raw,
      caret(0, 6),
      { _tag: "InsertLineBreak" },
      "- [ ] \n- [ ] 買票 ^t-a1",
    ],
    [
      "Enter before the marker pushes the line down whole",
      raw,
      caret(0, 0),
      { _tag: "InsertLineBreak" },
      "\n- [ ] 買票 ^t-a1",
    ],
    ["joined to a blank line above it", `\n${raw}`, caret(1, 0), { _tag: "DeleteBackward" }, raw],
    [
      "joined to a task above it, whose ID stays",
      `- [ ] 甲 ^t-b2\n${raw}`,
      range(0, 7, 6, 1),
      { _tag: "DeleteSelection" },
      "- [ ] 甲買票 ^t-b2",
    ],
    [
      "a break between two tasks, each with its ID",
      `- [ ] 甲乙 ^t-b2\n${raw}`,
      range(0, 7, 6, 1),
      { _tag: "InsertLineBreak" },
      "- [ ] 甲 ^t-b2\n- [ ] 買票 ^t-a1",
    ],
    [
      "a task pasted on a blank line",
      "\n",
      caret(0, 0),
      { _tag: "Paste", text: `${raw}\n- [ ] 乙` },
      `${raw}\n- [ ] 乙\n`,
    ],
  ])("%s", (_, before, selection, intent, after) => {
    const { state } = applyEditIntent(at(before, selection), intent);
    expect(textOf(state)).toBe(after);
    // What the editor holds is what reading the text again gives.
    expect(shown(state)).toEqual(shown(at(after)));
  });

  test("another character typed in the box, over none, leaves the ID", () => {
    const emptied = applyEditIntent(at(raw, caret(0, 4)), { _tag: "DeleteBackward" }).state;
    expect(shown(emptied)).toEqual(["- [] 買票"]);
    expect(taskLinesOf(emptied.note)).toEqual([]);
    const typed = applyEditIntent(emptied, { _tag: "InsertText", text: "x" }).state;
    expect(textOf(typed)).toBe("- [x] 買票 ^t-a1");
  });

  test("a line copied whole takes its ID along, part of one does not", () => {
    const text = `甲\n  ${raw}\n乙`;
    expect(selectedText(at(text, range(1, 0, 10)))).toBe(`  ${raw}`);
    expect(selectedText(at(text, range(1, 2, 10)))).toBe(raw);
    expect(selectedText(at(text, range(1, 8, 10)))).toBe("買票");
    expect(selectedText(at(text, range(1, 0, 9)))).toBe("  - [ ] 買");
    expect(selectedText(at(text, range(0, 0, 1, 2)))).toBe(text);
    expect(selectedText(at(text, range(1, 9, 1, 2)))).toBe("票\n乙");
  });
});

describe("the task lines an edit finishes", () => {
  const raw = "- [ ] 買票 ^t-a1";
  const finished = (
    text: string,
    selection: Selection,
    intent: Parameters<typeof applyEditIntent>[1],
  ) => {
    const state = at(text, selection);
    return linesFinished(state.note, applyEditIntent(state, intent)).map(({ id, status }) => [
      id,
      status,
    ]);
  };
  const toggle = { _tag: "ToggleTask", line: 0 } as const;
  const type = (text: string) => ({ _tag: "InsertText", text }) as const;

  test("by its box pressed, or typed in, or a line pasted", () => {
    expect(finished(raw, caret(0, 0), toggle)).toEqual([["t-a1", "done"]]);
    expect(finished("- [] 買票 ^t-a1", caret(0, 3), type("-"))).toEqual([["t-a1", "cancelled"]]);
    expect(finished(raw, range(0, 3, 4), type("x"))).toEqual([["t-a1", "done"]]);
    expect(finished("", caret(0, 0), { _tag: "Paste", text: "- [x] 買票 ^t-a1" })).toEqual([
      ["t-a1", "done"],
    ]);
  });

  test("none by opening it again, by typing in a finished one, or by checking what is no task", () => {
    expect(finished("- [x] 買票 ^t-a1", caret(0, 0), toggle)).toEqual([]);
    expect(finished("- [x] 買票 ^t-a1", caret(0, 8), type("了"))).toEqual([]);
    expect(finished("- [ ] 買票", caret(0, 0), toggle)).toEqual([]);
    expect(finished(`甲\n- [x] 換錢 ^t-a2\n${raw}`, caret(0, 1), type("乙"))).toEqual([]);
  });
});

describe("linking a line to a task", () => {
  test("adds the ID, takes it away, and both can be undone", () => {
    const before = at("甲\n- [x] 買票\n", caret(1, 7));
    const linked = linkTask(before, 1, "t-a1");
    expect(textOf(linked.state)).toBe("甲\n- [x] 買票 ^t-a1\n");
    expect(linked.state.selection).toEqual(before.selection);
    const history = recordEdit(emptyHistory, before, linked, "alone", 0);
    const undone = undo(history);
    expect(undone && textOf(undone.edit.state)).toBe("甲\n- [x] 買票\n");
    expect(undone?.edit.taskLink).toEqual({ id: "t-a1", linked: false });
    expect(undone && redo(undone.history)?.edit.taskLink).toEqual({ id: "t-a1", linked: true });
    expect(undone && textOf(redo(undone.history)?.edit.state ?? before)).toBe(
      "甲\n- [x] 買票 ^t-a1\n",
    );
    expect(textOf(linkTask(linked.state, 1, undefined).state)).toBe("甲\n- [x] 買票\n");
  });
});

describe("the task lines of a note", () => {
  test("each with its ID, title and state", () => {
    const { note } = at("- [ ] 買票 ^t-a1\n- [ ] 沒有\n> 1. [-]  訂房  ^t-b2\n- [x] ^t-c3");
    expect(taskLinesOf(note)).toEqual([
      { line: 0, id: "t-a1", title: "買票", status: "open" },
      { line: 2, id: "t-b2", title: "訂房", status: "cancelled" },
      { line: 3, id: "t-c3", title: "", status: "done" },
    ]);
  });

  test("set from outside, the selection staying by its text", () => {
    const state = at("- [ ] 買票 ^t-a1\n- [ ] ^t-b2", caret(0, 8));
    const { state: set } = setTaskLines(state, [
      { line: 0, title: "買", status: "done" },
      { line: 1, title: "訂房" },
    ]);
    expect(textOf(set)).toBe("- [x] 買 ^t-a1\n- [ ] 訂房 ^t-b2");
    expect(set.selection).toEqual(caret(0, 7));
  });

  test("in what an edit makes, the rest of it staying; nothing left of it, the note is the same one", () => {
    const start = at("甲\n- [ ] 買票 ^t-a1", caret(0, 1));
    const pasted = applyEditIntent(start, { _tag: "Paste", text: "\n- [x] 買票 ^t-a1\n乙" });
    expect(textOf(withTaskLinesSet(start, pasted, [{ line: 1, status: "open" }]).state)).toBe(
      "甲\n- [ ] 買票 ^t-a1\n乙\n- [ ] 買票 ^t-a1",
    );
    const checked = applyEditIntent(start, { _tag: "ToggleTask", line: 1 });
    const { state } = withTaskLinesSet(start, checked, [{ line: 1, status: "open" }]);
    expect(state.note).toBe(start.note);
  });

  test("undo of another edit does not bring back what was set from outside", () => {
    const start = at("甲\n- [ ] 買票 ^t-a1", caret(0, 1));
    const typed = applyEditIntent(start, { _tag: "InsertText", text: "乙" });
    let history = recordEdit(emptyHistory, start, typed, "typing", 0);
    const { state, replaced } = setTaskLines(typed.state, [{ line: 1, status: "done" }]);
    history = withLineReplaced(history, replaced);
    expect(textOf(state)).toBe("甲乙\n- [x] 買票 ^t-a1");
    expect(textOf(undo(history)?.edit.state ?? state)).toBe("甲\n- [x] 買票 ^t-a1");
  });

  test("undo of the check itself takes only that back, not the title changed since", () => {
    const start = at("- [ ] 買票 ^t-a1", caret(0, 8));
    const checked = applyEditIntent(start, { _tag: "ToggleTask", line: 0 });
    let history = recordEdit(emptyHistory, start, checked, "alone", 0);
    const { replaced } = setTaskLines(checked.state, [{ line: 0, title: "買車票" }]);
    history = withLineReplaced(history, replaced);
    const undone = undo(history);
    expect(undone && textOf(undone.edit.state)).toBe("- [ ] 買車票 ^t-a1");
    expect(undone && textOf(redo(undone.history)?.edit.state ?? start)).toBe("- [x] 買車票 ^t-a1");
  });

  test("a copy that followed the check stays checked when the check is undone", () => {
    const start = at("- [ ] 買票 ^t-a1\n- [ ] 買票 ^t-a1", caret(0, 8));
    const checked = applyEditIntent(start, { _tag: "ToggleTask", line: 0 });
    const history = recordEdit(emptyHistory, start, checked, "alone", 0);
    const { replaced } = setTaskLines(checked.state, [{ line: 1, status: "done" }]);
    const undone = undo(withLineReplaced(history, replaced));
    // The one line taken back is what tells the task, which the other follows.
    expect(undone && textOf(undone.edit.state)).toBe("- [ ] 買票 ^t-a1\n- [x] 買票 ^t-a1");
  });
});

test("the caret after a pasted task line is at the end of its text", () => {
  const { state } = applyEditIntent(at("", caret(0, 0)), {
    _tag: "Paste",
    text: "甲\n- [ ] 買票 ^t-a1",
  });
  expect(state.selection).toEqual(caret(1, 8));
});

describe("a task line pasted", () => {
  const pasteAt = (note: string, line: number, text: string) => {
    const state = createState(note);
    const placed = { ...state, selection: caret(line, lineText(state.note, line).length) };
    return applyEditIntent(placed, { _tag: "Paste", text }).state;
  };
  test.each([
    ["in an empty checkbox", "- [ ] 乙 ^t-2\n- [ ] ", "- [ ] 乙 ^t-2\n- [x] 甲 ^t-1"],
    ["in an empty item of a quote", "乙\n> - ", "乙\n> - [x] 甲 ^t-1"],
    ["after another's title", "乙\n- [ ] 丙 ^t-2", "乙\n- [ ] 丙- [x] 甲 ^t-2"],
    ["after some text", "乙\n丙", "乙\n丙- [x] 甲"],
  ])("%s", (_, note, after) => {
    const { note: now, selection } = pasteAt(note, 1, "- [x] 甲 ^t-1");
    expect(serializeNoteText(now)).toBe(after);
    expect(selection.focus).toEqual({ line: 1, column: lineText(now, 1).length });
  });
});

test("undoing the link keeps what the task gave the line since", () => {
  const before = createState("- [ ] 甲");
  const edit = linkTask(before, 0, "t-1");
  const history = recordEdit(emptyHistory, before, edit, "alone", 0);
  const aligned = setTaskLines(edit.state, [{ line: 0, title: "乙", status: "done" }]);
  const undone = undo(withLineReplaced(history, aligned.replaced));
  expect(undone && serializeNoteText(undone.edit.state.note)).toBe("- [x] 乙");
});
