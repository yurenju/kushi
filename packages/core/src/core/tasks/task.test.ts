import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import {
  addTask,
  changeTask,
  cleanTitle,
  emptyTasksFile,
  reapplyTasks,
  type TaskEdit,
  type TasksFile,
} from "./task.ts";
import { parseTasksFile, writeTasksFile } from "./tasks-file.ts";

const at = (time: string) => new Date(`2026-12-23T${time}:00.000Z`);
const hotel = (): TasksFile =>
  addTask(
    emptyTasksFile,
    { id: "t-1", title: "訂旅館", day: null },
    { at: at("09:00"), changeId: "c-1" },
  );

test("a new task's values are its first change", () => {
  expect(hotel().tasks).toMatchObject([
    {
      id: "t-1",
      title: "訂旅館",
      status: "open",
      day: null,
      deleted: false,
      changes: [
        {
          id: "c-1",
          at: "2026-12-23T09:00:00.000Z",
          set: { title: "訂旅館", status: "open", day: null },
        },
      ],
    },
  ]);
});

describe("changing a task", () => {
  test("adds one change holding only what is different", () => {
    const changed = changeTask(
      hotel(),
      "t-1",
      { title: "訂旅館", day: "2026-12-28", status: "done" },
      { at: at("10:00"), changeId: "c-2" },
    );
    expect(changed.tasks[0]).toMatchObject({ title: "訂旅館", day: "2026-12-28", status: "done" });
    expect(changed.tasks[0]?.changes.map(({ set }) => set)).toEqual([
      { title: "訂旅館", status: "open", day: null },
      { day: "2026-12-28", status: "done" },
    ]);
  });

  test("adds none when no value is different", () => {
    const file = hotel();
    expect(
      changeTask(
        file,
        "t-1",
        { title: "訂旅館", deleted: false },
        { at: at("10:00"), changeId: "c-2" },
      ),
    ).toBe(file);
  });

  test("a clock behind still makes the change the last one", () => {
    const changed = changeTask(
      hotel(),
      "t-1",
      { title: "訂民宿" },
      { at: at("08:00"), changeId: "c-0" },
    );
    expect(changed.tasks[0]).toMatchObject({
      title: "訂民宿",
      changes: [{ id: "c-1" }, { id: "c-0", at: "2026-12-23T09:00:00.001Z" }],
    });
  });

  test.each(["9999-12-31T23:59:59.999Z", "9999-12-31T23:59:59.999-12:00"])(
    "after a change at %s, the last a file can hold, the file still reads, and the edit counts",
    (last) => {
      const text = writeTasksFile(hotel()).replace("2026-12-23T09:00:00.000Z", last);
      expect(text).toContain(last);
      const edit = (from: string, title: string) => {
        const parsed = parseTasksFile(from);
        if (parsed._tag === "Err") return panic("does not read", parsed.error);
        // The ID sorts before the one the task has.
        const stamp = { at: at("10:00"), changeId: `a-${title}` };
        return writeTasksFile(changeTask(parsed.value, "t-1", { title }, stamp));
      };
      const parsed = parseTasksFile(edit(edit(text, "訂民宿"), "訂青年旅館"));
      expect(parsed._tag === "Ok" && parsed.value.tasks[0]).toMatchObject({
        title: "訂青年旅館",
        changes: [{}, {}, {}],
      });
    },
  );

  test("deleting and bringing back are changes too", () => {
    const deleted = changeTask(
      hotel(),
      "t-1",
      { deleted: true },
      { at: at("10:00"), changeId: "c-2" },
    );
    expect(deleted.tasks[0]?.deleted).toBe(true);
    const back = changeTask(
      deleted,
      "t-1",
      { deleted: false },
      { at: at("10:01"), changeId: "c-3" },
    );
    expect(back.tasks[0]).toMatchObject({ deleted: false, title: "訂旅館" });
    expect(back.tasks[0]?.changes).toHaveLength(3);
  });
});

describe("the description (說明)", () => {
  const stamp = (time: string, changeId: string) => ({ at: at(time), changeId });
  const described = (description: string) =>
    changeTask(hotel(), "t-1", { description }, stamp("10:00", "c-2"));

  test("a new task has none, or the one it is given, in its first change", () => {
    expect(hotel().tasks[0]?.description).toBe("");
    expect(hotel().tasks[0]?.changes[0]?.set).not.toHaveProperty("description");
    const [task] = addTask(
      emptyTasksFile,
      { id: "t-2", title: "買票", day: null, description: "靠窗" },
      stamp("09:00", "c-9"),
    ).tasks;
    expect(task).toMatchObject({
      description: "靠窗",
      changes: [{ set: { description: "靠窗" } }],
    });
  });

  test("is kept as it is written, with the title in one change", () => {
    const text = "  兩個晚上\r\n- 先問朋友\n\n";
    const changed = changeTask(
      hotel(),
      "t-1",
      { title: "訂民宿", description: text },
      stamp("10:00", "c-2"),
    );
    expect(changed.tasks[0]).toMatchObject({ title: "訂民宿", description: text });
    expect(changed.tasks[0]?.changes.slice(1).map(({ set }) => set)).toEqual([
      { title: "訂民宿", description: text },
    ]);
  });

  test("a blank one is none: nothing to record on a task without, empty on one with", () => {
    const file = hotel();
    expect(changeTask(file, "t-1", { description: " \n\t" }, stamp("10:00", "c-2"))).toBe(file);
    const cleared = changeTask(
      described("靠窗"),
      "t-1",
      { description: "\n" },
      stamp("11:00", "c-3"),
    );
    expect(cleared.tasks[0]?.description).toBe("");
    expect(cleared.tasks[0]?.changes.at(-1)?.set).toEqual({ description: "" });
  });
});

describe("putting this device's tasks into the file as it is now", () => {
  const here = changeTask(
    hotel(),
    "t-1",
    { day: "2026-12-28" },
    { at: at("10:00"), changeId: "c-here" },
  );

  test("a task in both has the changes of both", () => {
    const there = changeTask(
      hotel(),
      "t-1",
      { title: "訂民宿" },
      { at: at("11:00"), changeId: "c-there" },
    );
    const [task] = reapplyTasks(there, here.tasks).tasks;
    expect(task).toMatchObject({ title: "訂民宿", day: "2026-12-28" });
    expect(task?.changes.map(({ id }) => id)).toEqual(["c-1", "c-here", "c-there"]);
  });

  test("one only here is added, one only there stays", () => {
    const there = addTask(
      emptyTasksFile,
      { id: "t-2", title: "買票", day: null },
      { at: at("08:00"), changeId: "c-9" },
    );
    expect(reapplyTasks(there, here.tasks).tasks.map(({ title }) => title)).toEqual([
      "買票",
      "訂旅館",
    ]);
  });
});

test("a change says who made it when told, and nothing of it when not", () => {
  const added = addTask(
    hotel(),
    { id: "t-2", title: "買票", day: null },
    { at: at("10:00"), changeId: "c-2", by: "Claude" },
  );
  const changed = changeTask(
    changeTask(added, "t-1", { status: "done" }, { at: at("11:00"), changeId: "c-3" }),
    "t-1",
    { status: "open" },
    { at: at("12:00"), changeId: "c-4", by: "Claude" },
  );
  const [hotelTask, tickets] = changed.tasks;
  expect(tickets?.changes[0]?.by).toBe("Claude");
  expect(hotelTask?.changes.map((change) => ("by" in change ? change.by : "nobody"))).toEqual([
    "nobody",
    "nobody",
    "Claude",
  ]);
});

test("a title is kept without the space around it, and a blank one is none", () => {
  expect(cleanTitle("  訂 旅館 　")).toBe("訂 旅館");
  expect(cleanTitle(" 　\t")).toBeUndefined();
});

test("a title is one line", () => {
  expect(cleanTitle("訂旅館\n  京都 \r\n\n兩晚\n")).toBe("訂旅館 京都 兩晚");
  expect(cleanTitle("訂旅館\r京都\u2028兩晚")).toBe("訂旅館 京都 兩晚");
});

describe("the day a task was finished on (完成日期)", () => {
  const done = (edit: TaskEdit = {}) =>
    changeTask(hotel(), "t-1", { status: "done", ...edit }, { at: at("10:00"), changeId: "c-2" });
  const then = (file: TasksFile, edit: TaskEdit) =>
    changeTask(file, "t-1", edit, { at: at("11:00"), changeId: "c-3" });
  const givenIn = (file: TasksFile) => file.tasks[0]?.finishedOn;
  const setsIn = (file: TasksFile) => file.tasks[0]?.changes.slice(1).map(({ set }) => set);

  test("is given with the status or later, before the task was made too, at the time it is said", () => {
    const together = done({ finishedOn: "2026-11-02" });
    expect(together.tasks[0]).toMatchObject({ status: "done", finishedOn: "2026-11-02" });
    expect(setsIn(together)).toEqual([{ status: "done", finishedOn: "2026-11-02" }]);
    const later = then(done(), { finishedOn: "2026-12-22" });
    expect(givenIn(later)).toBe("2026-12-22");
    expect(setsIn(later)).toEqual([{ status: "done" }, { finishedOn: "2026-12-22" }]);
    expect(later.tasks[0]?.changes.at(-1)?.at).toBe("2026-12-23T11:00:00.000Z");
  });

  test("is not written by finishing a task alone", () => {
    expect(givenIn(done())).toBeNull();
    expect(setsIn(done())).toEqual([{ status: "done" }]);
  });

  test("is what was given since the status last changed, and none for an open task", () => {
    const given = done({ finishedOn: "2026-12-22" });
    expect(givenIn(then(given, { status: "cancelled" }))).toBeNull();
    expect(givenIn(then(given, { status: "cancelled", finishedOn: "2026-12-21" }))).toBe(
      "2026-12-21",
    );
    const reopened = then(given, { status: "open" });
    expect(givenIn(reopened)).toBeNull();
    expect(givenIn(then(reopened, { status: "done" }))).toBeNull();
  });

  test("is not given to an open task, nor again when it is the same", () => {
    const open = hotel();
    expect(then(open, { finishedOn: "2026-12-22" })).toBe(open);
    expect(setsIn(then(done(), { status: "open", finishedOn: "2026-12-22" }))).toEqual([
      { status: "done" },
      { status: "open" },
    ]);
    const given = done({ finishedOn: "2026-12-22" });
    expect(then(given, { status: "done", finishedOn: "2026-12-22" })).toBe(given);
  });
});
