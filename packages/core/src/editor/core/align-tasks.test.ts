import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import {
  addTask,
  changeTask,
  emptyTasksFile,
  mergeTasks,
  type TaskEdit,
  type TasksFile,
} from "../../core/tasks/index.ts";
import {
  alignTaskLines,
  followTasks,
  type Matched,
  matchedIn,
  mergeByTasks,
} from "./align-tasks.ts";
import { createState } from "./edit-intents.ts";
import { serializeNoteText } from "./note-text.ts";
import { setTaskLines, taskLinesOf } from "./task-lines.ts";

let stamps = 0;
const stamp = () => ({ at: new Date(2026, 0, 1, 0, 0, ++stamps), changeId: `c${stamps}` });
const store = (title: string, edit: TaskEdit = {}) =>
  changeTask(
    addTask(emptyTasksFile, { id: "t-1", title, day: null }, stamp()),
    "t-1",
    edit,
    stamp(),
  );

/** Aligns a note with a tasks file, as opening it does. */
const align = (text: string, file: TasksFile, matched: Matched, held: readonly number[] = []) => {
  const state = createState(text);
  const aligned = alignTaskLines(taskLinesOf(state.note), file, matched, new Set(held));
  return {
    text: serializeNoteText(setTaskLines(state, aligned.lines).state.note),
    file: aligned.edits.reduce((now, { id, edit }) => changeTask(now, id, edit, stamp()), file),
    edits: aligned.edits.map(({ edit }) => edit),
    matched: aligned.matched,
  };
};
const was = (title: string, status: "open" | "done" = "open"): Matched =>
  new Map([["t-1", { title, status, known: [] }]]);

describe("what a line and its task come to", () => {
  test.each<[string, string, TaskEdit, Matched, string, TaskEdit[]]>([
    ["nothing changed", "- [ ] 甲", {}, was("甲"), "- [ ] 甲", []],
    ["the task changed", "- [ ] 甲", { status: "done", title: "乙" }, was("甲"), "- [x] 乙", []],
    [
      "the line changed",
      "- [x] 乙",
      {},
      was("甲"),
      "- [x] 乙",
      [{ title: "乙" }, { status: "done" }],
    ],
    ["both, to the same", "- [x] 甲", { status: "done" }, was("甲"), "- [x] 甲", []],
    [
      "both, to different things: the task wins, the line's is in its history",
      "- [ ] 乙",
      { title: "丙" },
      was("甲"),
      "- [ ] 丙",
      [{ title: "乙" }, { title: "丙" }],
    ],
    [
      "the title here, the status there: both are kept",
      "- [ ] 乙",
      { status: "done" },
      was("甲"),
      "- [x] 乙",
      [{ title: "乙" }],
    ],
    ["no record: the task wins", "- [x] 乙", {}, new Map(), "- [ ] 甲", []],
    ["the title emptied: the task keeps its own", "- [ ] ", {}, was("甲"), "- [ ] ", []],
    ["emptied, and changed there", "- [ ] ", { title: "乙" }, was("甲"), "- [ ] 乙", []],
  ])("%s", (_, line, there, matched, after, edits) => {
    const result = align(`${line} ^t-1`, store("甲", there), matched);
    expect(result.text).toBe(`${after} ^t-1`);
    expect(result.edits).toEqual(edits);
    // Once aligned, there is nothing more to do.
    const again = align(result.text, result.file, result.matched);
    expect([again.text, again.edits]).toEqual([result.text, []]);
  });

  test("a line that says what its task did meanwhile is behind, not changed", () => {
    const start = store("甲");
    const before = align("- [ ] 甲 ^t-1", start, new Map()).matched;
    const done = changeTask(start, "t-1", { status: "done" }, stamp());
    const opened = changeTask(done, "t-1", { status: "open" }, stamp());
    // Checked on another device, which wrote it in the note, then unchecked on the task page.
    const behind = align("- [x] 甲 ^t-1", opened, before);
    expect([behind.text, behind.edits]).toEqual(["- [ ] 甲 ^t-1", []]);
    // Checked in the line by another program once both were seen open again.
    const seen = matchedIn("- [ ] 甲 ^t-1", opened, before);
    expect(seen.all).toBe(true);
    expect(align("- [x] 甲 ^t-1", opened, seen.matched).edits).toEqual([{ status: "done" }]);
  });

  test("what a note and its tasks both say is known, the rest as before", () => {
    const file = store("甲", { status: "done" });
    const known = file.tasks[0]?.changes.map(({ id }) => id);
    expect(matchedIn("- [x] 甲 ^t-1\n- [ ] 沒了 ^t-9", file, new Map())).toEqual({
      matched: new Map([["t-1", { title: "甲", status: "done", known }]]),
      all: true,
    });
    expect(matchedIn("- [ ] 甲 ^t-1", file, was("乙"))).toEqual({
      matched: was("甲"),
      all: false,
    });
    expect(matchedIn("- [ ] 甲 ^t-1", file, new Map()).matched).toEqual(new Map());
  });

  test("a deleted task and one not in the store leave their lines alone", () => {
    const text = "- [x] 乙 ^t-1\n- [x] 丙 ^t-2";
    const result = align(text, store("甲", { deleted: true }), was("甲"));
    expect([result.text, result.edits]).toEqual([text, []]);
  });

  test("two lines of one task change together", () => {
    const result = align("- [x] 甲 ^t-1\n1. [ ] 甲 ^t-1", store("甲"), was("甲"));
    expect(result.text).toBe("- [x] 甲 ^t-1\n1. [x] 甲 ^t-1");
    expect(result.edits).toEqual([{ status: "done" }]);
  });

  test("a title being typed waits, its status does not", () => {
    const typing = align("- [x] 甲乙 ^t-1", store("甲", { title: "丙" }), was("甲"), [0]);
    expect(typing.text).toBe("- [x] 甲乙 ^t-1");
    expect(typing.edits).toEqual([{ status: "done" }]);
    const left = align(typing.text, typing.file, typing.matched);
    expect(left.text).toBe("- [x] 丙 ^t-1");
    expect(left.edits).toEqual([{ title: "甲乙" }, { title: "丙" }]);
    // Nothing known to have matched: what the line says is no change of it.
    expect(align("- [ ] 乙 ^t-1", store("甲"), new Map(), [0]).text).toBe("- [ ] 甲 ^t-1");
  });
});

test("the text of a note follows its tasks, byte for byte elsewhere", () => {
  const text = "\uFEFF甲\r\n- [ ] 舊 ^t-1  \r\n```\n- [ ] 舊 ^t-1\n```\n- [ ] 沒連\n";
  expect(followTasks(text, store("新", { status: "done" }))).toBe(
    "\uFEFF甲\r\n- [x] 新 ^t-1  \r\n```\n- [ ] 舊 ^t-1\n```\n- [ ] 沒連\n",
  );
});

test("two devices that each changed a line come to the same, whichever file arrives first", () => {
  const titles = fc.constantFrom("甲", "乙", "丙");
  const status = fc.constantFrom<"open" | "done" | "cancelled">("open", "done", "cancelled");
  const said = fc.record({ title: titles, status });
  const box = { open: " ", done: "x", cancelled: "-" };
  const textOf = ({ title, status: is }: { title: string; status: keyof typeof box }) =>
    `- [${box[is]}] ${title} ^t-1`;
  fc.assert(
    fc.property(said, said, (here, there) => {
      const start = store("甲");
      const a = align(textOf(here), start, was("甲"));
      const b = align(textOf(there), start, was("甲"));
      const merged = mergeTasks(a.file, b.file);
      // Each note is as its own device left it; the tasks are both devices'.
      const nowA = align(a.text, merged, a.matched);
      const nowB = align(b.text, merged, b.matched);
      expect(nowA.text).toBe(nowB.text);
      expect([nowA.edits, nowB.edits]).toEqual([[], []]);
    }),
  );
});

describe("a note changed in two places", () => {
  const LINE = "- [ ] 甲 ^t-1";
  const file = store("甲", { title: "乙", status: "done" });
  const merged = (theirs: string, ours: string, base = LINE, tasks = file) =>
    mergeByTasks(theirs, ours, tasks, base);

  test.each<[string, string, string, string | undefined]>([
    [
      "only its task lines, each otherwise",
      "- [ ] 乙 ^t-1\n",
      "- [x] 甲 ^t-1\n",
      "- [x] 乙 ^t-1\n",
    ],
    ["written in there", "甲\n- [ ] 甲 ^t-1", "- [x] 甲 ^t-1", "甲\n- [x] 甲 ^t-1"],
    ["written in here", "- [x] 甲 ^t-1", "- [ ] 乙 ^t-1\n乙", "- [x] 乙 ^t-1\n乙"],
    ["written in in both", "- [x] 甲 ^t-1\n甲", "- [ ] 甲 ^t-1\n乙", undefined],
    ["given a title its task does not know", "- [ ] 丙 ^t-1", "- [x] 甲 ^t-1", "- [x] 丙 ^t-1"],
    [
      "given a status its task does not know, written in",
      "- [ ] 甲 ^t-1\n乙",
      "- [-] 甲 ^t-1",
      "- [-] 甲 ^t-1\n乙",
    ],
    ["given two titles, one not known", "- [ ] 丙 ^t-1", "- [ ] 乙 ^t-1", undefined],
    ["given two titles, neither known", "- [ ] 丙 ^t-1", "- [ ] 丁 ^t-1", undefined],
    ["unlinked there, checked here", "- [ ] 甲", "- [x] 甲 ^t-1", "- [ ] 甲"],
    ["taken out there, given a title here", "甲", "- [ ] 丙 ^t-1", undefined],
    ["followed in both, written in one", "- [x] 甲 ^t-1", "- [x] 甲 ^t-1\n乙", "- [x] 甲 ^t-1\n乙"],
    [
      "a line of no task there is, as before",
      "- [ ] 甲 ^t-1\n乙",
      "- [ ] 甲 ^t-1",
      "- [ ] 甲 ^t-1\n乙",
    ],
  ])("%s", (_, theirs, ours, after) => {
    expect(merged(theirs, ours)).toBe(after);
  });

  test("one followed to a check that was taken back since does not bring it back", () => {
    const opened = changeTask(store("甲", { status: "done" }), "t-1", { status: "open" }, stamp());
    expect(merged("- [ ] 甲 ^t-1\n乙", "- [x] 甲 ^t-1", LINE, opened)).toBe("- [ ] 甲 ^t-1\n乙");
  });

  test.each(["- [ ]  甲  ^t-1", "- [X] 甲\t^t-1", "- [ ]  ^t-1"])(
    "however %j is written",
    (line) => {
      const base = `${LINE}\n${line.replace("t-1", "t-9")}`;
      expect(merged(`${base}\n乙`, base.replace(LINE, "- [x] 甲 ^t-1"), base)).toBe(
        `${base.replace(LINE, "- [x] 甲 ^t-1")}\n乙`,
      );
    },
  );

  test("one checked, then unchecked in the line alone, stays unchecked", () => {
    const done = store("甲", { status: "done" });
    expect(merged("- [ ] 甲 ^t-1", "- [x] 甲 ^t-1\n乙", "- [x] 甲 ^t-1", done)).toBe(
      "- [ ] 甲 ^t-1\n乙",
    );
  });

  test("lines of no task, or a deleted one, are no matter where they are alike", () => {
    const more = "\n- [ ] 沒了 ^t-9";
    expect(merged(`- [ ] 乙 ^t-1${more}`, `- [x] 甲 ^t-1${more}`, LINE + more)).toBe(
      `- [x] 乙 ^t-1${more}`,
    );
  });
});
