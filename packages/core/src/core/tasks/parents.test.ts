import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { mergeTasks } from "./merge.ts";
import {
  addTask,
  changeTask,
  emptyTasksFile,
  reapplyTasks,
  type TaskEdit,
  type TasksFile,
} from "./task.ts";
import { parseTasksFile, writeTasksFile } from "./tasks-file.ts";
import { asList, asRecord, read } from "./tasks-file-testing.ts";

const at = (time: string) => new Date(`2026-12-23T${time}:00.000Z`);

const add = (file: TasksFile, id: string, time: string, parent: string | null = null) =>
  addTask(file, { id, title: id, day: null, parent }, { at: at(time), changeId: `made-${id}` });
const edit = (file: TasksFile, id: string, set: TaskEdit, time: string, changeId = `at-${time}`) =>
  changeTask(file, id, set, { at: at(time), changeId });

const parentsOf = (file: TasksFile) =>
  Object.fromEntries(file.tasks.map(({ id, parent }) => [id, parent]));

/** A, B and C, none under another. */
const three = ["A", "B", "C"].reduce((file, id) => add(file, id, "09:00"), emptyTasksFile);

/** Both ways round, which come to the same. */
const merged = (a: TasksFile, b: TasksFile) => {
  const one = mergeTasks(a, b);
  expect(writeTasksFile(mergeTasks(b, a))).toBe(writeTasksFile(one));
  return one;
};

describe("a task's parent (父任務)", () => {
  test("is given as it is added, or later; null takes it out", () => {
    const file = add(three, "D", "09:30", "A");
    expect(file.tasks.at(-1)).toMatchObject({
      parent: "A",
      changes: [{ set: { title: "D", parent: "A" } }],
    });
    const moved = edit(file, "D", { parent: "B" }, "10:00");
    expect(parentsOf(moved)["D"]).toBe("B");
    expect(parentsOf(edit(moved, "D", { parent: null }, "10:01"))["D"]).toBeNull();
    // As it was already, nothing is recorded.
    expect(edit(moved, "D", { parent: "B" }, "10:01")).toBe(moved);
  });

  test("a task without one is written as before; one with it has it beside its changes and in them", () => {
    expect(writeTasksFile(three)).not.toContain("parent");
    const text = writeTasksFile(edit(three, "A", { parent: "B" }, "10:00"));
    const [task] = asList(asRecord(JSON.parse(text))["tasks"]).map(asRecord);
    expect(task).toMatchObject({ parent: "B", changes: [{}, { set: { parent: "B" } }] });
    expect(asRecord(JSON.parse(text))["version"]).toBe(1);
    expect(writeTasksFile(read(text))).toBe(text);
  });

  test("an edit of anything else leaves it", () => {
    const file = edit(three, "A", { parent: "B" }, "10:00");
    expect(parentsOf(edit(file, "A", { title: "甲" }, "10:01"))["A"]).toBe("B");
  });

  test("an edit of anything else leaves it, also after a move that would have closed a cycle", () => {
    const file = edit(three, "A", { parent: "B" }, "10:00");
    const other = edit(three, "B", { parent: "A" }, "10:01");
    const settled = merged(file, other);
    expect(parentsOf(settled)).toMatchObject({ A: "B", B: null });
    const renamed = edit(settled, "B", { title: "乙" }, "10:02");
    expect(parentsOf(renamed)).toMatchObject({ A: "B", B: null });
    expect(parentsOf(read(writeTasksFile(renamed)))).toMatchObject({ A: "B", B: null });
  });

  test("an edit of anything else reads no other task's history, however many there are", () => {
    const file = edit(three, "A", { parent: "B" }, "10:00");
    let reads = 0;
    const watched = {
      ...file,
      tasks: file.tasks.map((task) =>
        task.id === "C"
          ? task
          : {
              ...task,
              get changes() {
                reads += 1;
                return task.changes;
              },
            },
      ),
    };
    expect(edit(watched, "C", { status: "done" }, "10:01").tasks[2]?.status).toBe("done");
    expect(reads).toBe(0);
  });

  test("that is no text is malformed, with where", () => {
    const text = writeTasksFile(edit(three, "A", { parent: "B" }, "10:00"));
    expect(parseTasksFile(text.replaceAll('"parent":"B"', '"parent":1'))).toMatchObject({
      error: { problem: { where: "tasks[0].changes[1].set.parent" } },
    });
  });

  test("that is no task in the file is kept as it is", () => {
    const file = edit(three, "A", { parent: "gone" }, "10:00");
    expect(parentsOf(read(writeTasksFile(file)))["A"]).toBe("gone");
  });
});

describe("a cycle", () => {
  test("is not made here: neither under itself nor under one below it", () => {
    const file = edit(edit(three, "B", { parent: "A" }, "10:00"), "C", { parent: "B" }, "10:01");
    expect(edit(file, "A", { parent: "A" }, "10:02")).toBe(file);
    expect(edit(file, "A", { parent: "C" }, "10:02")).toBe(file);
    // What else is changed with it is.
    const [task] = edit(file, "A", { parent: "C", title: "甲" }, "10:02").tasks;
    expect(task).toMatchObject({ title: "甲", parent: null });
    expect(task?.changes.at(-1)?.set).toEqual({ title: "甲" });
  });

  test("two devices made between them is left out: the later change, which stays in the history", () => {
    const file = merged(
      edit(three, "A", { parent: "B" }, "10:00"),
      edit(three, "B", { parent: "A" }, "11:00"),
    );
    expect(parentsOf(file)).toEqual({ A: "B", B: null, C: null });
    expect(file.tasks[1]?.changes.at(-1)?.set).toEqual({ parent: "A" });
    // What other programs read is what counts, too.
    const written = asList(asRecord(JSON.parse(writeTasksFile(file)))["tasks"]).map(asRecord);
    expect(written.map((task) => task["parent"])).toEqual(["B", undefined, undefined]);
    expect(parentsOf(read(writeTasksFile(file)))).toEqual(parentsOf(file));
  });

  test("left out, the task stays under the parent it had then", () => {
    const start = edit(three, "B", { parent: "C" }, "09:30");
    const file = merged(
      edit(start, "A", { parent: "B" }, "10:00"),
      edit(start, "B", { parent: "A" }, "11:00"),
    );
    expect(parentsOf(file)).toEqual({ A: "B", B: "C", C: null });
    // It is under C, so to put it there is no change, and to take it out is one.
    expect(edit(file, "B", { parent: "C" }, "12:00")).toBe(file);
    expect(parentsOf(edit(file, "B", { parent: null }, "12:00"))["B"]).toBeNull();
  });

  test("a parent left out stays so when what stood in its way moves later", () => {
    const file = merged(
      edit(three, "A", { parent: "B" }, "10:00"),
      edit(three, "B", { parent: "A" }, "11:00"),
    );
    expect(parentsOf(edit(file, "A", { parent: "C" }, "12:00"))).toEqual({
      A: "C",
      B: null,
      C: null,
    });
  });

  test("in a file written by hand, a task its own parent, breaks nothing", () => {
    const text = writeTasksFile(edit(three, "A", { parent: "B" }, "10:00"));
    expect(parentsOf(read(text.replaceAll('"parent":"B"', '"parent":"A"')))["A"]).toBeNull();
  });
});

test("a clock behind does not put a move before those of other tasks it goes by", () => {
  // B left A at 15:00, by another device's clock, so A may go under B. Here it is 08:00.
  const file = edit(edit(three, "B", { parent: "A" }, "10:00"), "B", { parent: null }, "15:00");
  const moved = edit(file, "A", { parent: "B" }, "08:00", "c-0");
  expect(parentsOf(moved)).toEqual({ A: "B", B: null, C: null });
  expect(moved.tasks[0]?.changes.at(-1)).toMatchObject({
    id: "c-0",
    at: "2026-12-23T15:00:00.001Z",
  });
  expect(parentsOf(read(writeTasksFile(moved)))["A"]).toBe("B");
  // Any other change goes by the task's own alone.
  expect(edit(file, "A", { title: "甲" }, "09:10").tasks[0]?.changes.at(-1)?.at).toBe(
    "2026-12-23T09:10:00.000Z",
  );
});

test("nor does it put a new subtask before its siblings, or before those moves", () => {
  const file = edit(add(three, "D", "15:00", "A"), "B", { parent: "A" }, "15:10");
  const added = add(file, "E", "08:00", "D");
  expect(added.tasks.at(-1)?.changes[0]?.at).toBe("2026-12-23T15:10:00.001Z");
  // With a clock that is right, or under no other, it is made when it is made.
  expect(add(file, "E", "16:00", "D").tasks.at(-1)?.changes[0]?.at).toBe(
    "2026-12-23T16:00:00.000Z",
  );
  expect(add(file, "E", "08:00").tasks.at(-1)?.changes[0]?.at).toBe("2026-12-23T08:00:00.000Z");
});

test("changes put into a file changed meanwhile come to one answer with all of its own", () => {
  const there = edit(three, "A", { parent: "B" }, "10:00");
  const here = edit(three, "B", { parent: "A" }, "11:00");
  const mine = here.tasks.find(({ id }) => id === "B") ?? panic("no B");
  expect(parentsOf(reapplyTasks(there, [mine]))).toEqual({ A: "B", B: null, C: null });
});

test("thousands of tasks, one under another, are read in no time", () => {
  const count = 5000;
  const tasks = Array.from({ length: count }, (_, index) => ({
    id: `t-${index}`,
    changes: [
      {
        id: `c-${index}`,
        at: new Date(Date.UTC(2026, 0, 1) + index).toISOString(),
        set: { title: "一件事", ...(index === 0 ? {} : { parent: `t-${index - 1}` }) },
      },
    ],
  }));
  const file = read(JSON.stringify({ version: 1, tasks }));
  expect(file.tasks.at(-1)?.parent).toBe(`t-${count - 2}`);
});
