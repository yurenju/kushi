import { describe, expect, test } from "vitest";
import type { TaskStatus } from "../../core/tasks/index.ts";
import { askingBelow, type StatusQuestion } from "./asking-below.ts";
import type { EditOf } from "./saved-tasks.ts";
import { openTasks, tasksText } from "./tasks-testing.ts";

/**
 * 搬家, over 找房子, done, with 看三間 below it; 打包 with 買紙箱; 退租,
 * cancelled; 問房東, deleted, with 要押金 below it.
 */
const MOVING = tasksText(
  { title: "搬家" },
  { title: "找房子", parent: "搬家", status: "done" },
  { title: "看三間", parent: "找房子" },
  { title: "打包", parent: "搬家" },
  { title: "買紙箱", parent: "打包" },
  { title: "退租", parent: "搬家", status: "cancelled" },
  { title: "問房東", parent: "搬家", deleted: true },
  { title: "要押金", parent: "問房東" },
);

/** The person gives the task `id` this status: what is asked, and the edits below it that go with it, once they are known. */
const giving = async (id: string, status: TaskStatus, settled?: ReadonlySet<string>) => {
  const opened = await openTasks(MOVING);
  const asked: StatusQuestion[] = [];
  const given: (readonly EditOf[])[] = [];
  askingBelow(
    { store: opened.store, ask: (question) => void asked.push(question) },
    { id, title: id },
    status,
    (below) => void given.push(below),
    settled,
  );
  return { ...opened, asked, given };
};
const all = (status: TaskStatus, ...ids: readonly string[]) =>
  ids.map((id) => ({ id, edit: { status } }));

describe("done or cancelled, with some below it still to do", () => {
  test.each(["done", "cancelled"] as const)(
    "%s, it asks, with how many on every level, and nothing is given before the answer",
    async (status) => {
      const { asked, given } = await giving("搬家", status);
      expect(asked).toEqual([expect.objectContaining({ title: "搬家", status, open: 3 })]);
      expect(given).toEqual([]);
    },
  );

  test.each([
    ["done", all("done", "打包", "看三間", "買紙箱")],
    ["cancelled", all("cancelled", "打包", "看三間", "買紙箱")],
    [undefined, []],
  ] as const)("answered %s, those below get that, no others", async (below, edits) => {
    const { asked, given } = await giving("搬家", "done");
    asked[0]?.onAnswer(below);
    expect(given).toEqual([edits]);
  });

  test("one added below meanwhile, not in the number, is left alone, and so is one finished meanwhile", async () => {
    const { asked, given, elsewhere, comeBack } = await giving("搬家", "done");
    elsewhere(
      { task: "找人", changeId: "made", set: { title: "找人" }, minute: -2 },
      { task: "找人", changeId: "put", set: { parent: "搬家" }, minute: -1 },
      { task: "打包", changeId: "done", set: { status: "done" }, minute: -1 },
    );
    await comeBack();
    asked[0]?.onAnswer("cancelled");
    expect(given).toEqual([all("cancelled", "看三間", "買紙箱")]);
  });

  test("those the same action finishes are neither counted nor changed", async () => {
    const { asked, given } = await giving("搬家", "done", new Set(["打包"]));
    expect(asked[0]?.open).toBe(2);
    asked[0]?.onAnswer("done");
    expect(given).toEqual([all("done", "看三間", "買紙箱")]);
  });
});

test.each([
  ["with none below it to do", "買紙箱", "done"],
  ["opened again, some below it to do", "搬家", "open"],
] as const)("%s, nothing is asked, and those below are left alone", async (_, id, status) => {
  const { asked, given } = await giving(id, status);
  expect(asked).toEqual([]);
  expect(given).toEqual([[]]);
});

test("its last subtask done, a task stays open", async () => {
  const { store, wait, stands } = await openTasks(
    tasksText({ title: "搬家" }, { title: "打包", parent: "搬家" }),
  );
  store.change("打包", { status: "done" });
  await wait(1000);
  expect([stands("打包").status, stands("搬家").status]).toEqual(["done", "open"]);
});
