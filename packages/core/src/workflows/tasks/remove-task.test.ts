import { describe, expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { panic } from "../../lib/result/index.ts";
import { TASKS } from "../../sync/tasks-file-testing.ts";
import { removeTask } from "./remove-task.ts";
import { ofNewerKushi, openTasks, tasksText } from "./tasks-testing.ts";

type Opened = Awaited<ReturnType<typeof openTasks>>;

/** Deletes the task `id`, and has that written. */
const remove = async ({ store, tell, wait }: Opened, id: string) => {
  const removal = removeTask(store, tell, id) ?? panic("it is not deleted");
  await wait(1000);
  return removal;
};
const deleted = ({ stored }: Opened) =>
  stored()
    .filter((task) => task.deleted)
    .map(({ title }) => title);
/** Each task told to be back without its folder: which, and whose that is now. */
const unlinkedTold = ({ told }: Opened) =>
  told.flatMap((news) =>
    news._tag === "BackWithoutFolder"
      ? [[news.task.title, news.task.folder, news.other.title]]
      : [],
  );

test("undone, what was done to them elsewhere meanwhile is left as it is", async () => {
  const opened = await openTasks(
    tasksText(
      { title: "搬家" },
      { title: "打包", parent: "搬家" },
      { title: "買紙箱", parent: "打包" },
      { title: "問房東", parent: "搬家", deleted: true },
    ),
  );
  const removal = await remove(opened, "搬家");
  expect(removal.below).toBe(2);
  expect(deleted(opened)).toEqual(["搬家", "打包", "買紙箱", "問房東"]);
  // Another device renamed 打包, and brought 買紙箱 back and deleted it again.
  opened.elsewhere(
    { task: "打包", changeId: "x-1", set: { title: "打包行李" }, minute: 5 },
    { task: "買紙箱", changeId: "x-2", set: { deleted: false }, minute: 5 },
    { task: "買紙箱", changeId: "x-3", set: { deleted: true }, minute: 6 },
  );
  await opened.comeBack();
  expect(removal.undo()).toBe(true);
  await opened.wait(1000);
  expect(deleted(opened)).toEqual(["買紙箱", "問房東"]);
  expect(opened.stands("打包").title).toBe("打包行李");
});

describe("undone, its folder", () => {
  const FOLDER = "專案/陽台種菜";

  test("linked to another task since is that one's, which is told", async () => {
    const opened = await openTasks(
      tasksText({ title: "陽台種菜", folder: FOLDER }, { title: "訂旅館" }),
    );
    const removal = await remove(opened, "陽台種菜");
    opened.elsewhere({
      task: "訂旅館",
      changeId: "x",
      set: { folder: notePath(FOLDER) },
      minute: 1,
    });
    await opened.comeBack();
    expect(removal.undo()).toBe(true);
    await opened.wait(1000);
    expect(opened.stands("陽台種菜")).toMatchObject({ deleted: false, folder: null });
    expect(opened.stands("訂旅館").folder).toBe(FOLDER);
    expect(unlinkedTold(opened)).toEqual([["陽台種菜", FOLDER, "訂旅館"]]);
  });

  test("linked to both before is not lost, and nothing is told", async () => {
    const opened = await openTasks(
      tasksText(
        { title: "先連的", folder: FOLDER, minute: -9000 },
        { title: "後連的", folder: FOLDER, minute: -8000 },
      ),
    );
    const removal = await remove(opened, "先連的");
    expect(removal.undo()).toBe(true);
    await opened.wait(1000);
    expect(opened.stands("先連的")).toMatchObject({ deleted: false, folder: FOLDER });
    expect(unlinkedTold(opened)).toEqual([]);
  });
});

test("nothing is deleted, nor brought back, while the tasks can be seen but not changed", async () => {
  const opened = await openTasks(tasksText({ title: "搬家" }, { title: "打包" }));
  const removal = await remove(opened, "搬家");
  const newer = ofNewerKushi(opened.vault.textOf(TASKS) ?? panic("there is no tasks file"));
  opened.vault.writeOutside(TASKS, newer);
  await opened.comeBack();
  const titles = opened.store.getSnapshot().file.tasks.map(({ title }) => title);
  expect(titles).toEqual(["搬家", "打包"]);
  expect(removal.undo()).toBe(false);
  expect(removeTask(opened.store, opened.tell, "打包")).toBeUndefined();
  await opened.wait(1000);
  expect(opened.vault.textOf(TASKS)).toBe(newer);
});
