// The saving and syncing of the tasks (任務庫). What the app shows of it, and a
// write that fails or finds a file Kushi must not change: apps/web's tasks.test.tsx.
import { describe, expect, test } from "vitest";
import type { TaskEdit } from "../../core/tasks/index.ts";
import { notePath } from "../../core/vault/vault-contract.ts";
import { TASKS } from "../../sync/tasks-file-testing.ts";
import { openTasks, tasksText } from "./tasks-testing.ts";

const SECOND = 1000;

describe("the file changed elsewhere before what was changed here is written", () => {
  /** Has another device add 打包. */
  const PACK = { task: "打包", changeId: "there", set: { title: "打包" }, minute: -1 };

  test("each adding a task: both are kept, with no conflict copy, and the next goes on from there", async () => {
    const { store, elsewhere, stored, wait, told, vault } = await openTasks(
      tasksText({ title: "訂旅館" }),
    );
    store.add("買票", null);
    elsewhere(PACK);
    await wait(SECOND);
    const titles = () => stored().map(({ title }) => title);
    expect(titles()).toEqual(["訂旅館", "打包", "買票"]);
    expect(store.getSnapshot().file.tasks).toHaveLength(3);
    store.add("換錢", null);
    await wait(SECOND);
    expect(titles()).toEqual(["訂旅館", "打包", "買票", "換錢"]);
    expect(told.filter(({ _tag }) => _tag !== "NotSavedOver")).toEqual([]);
    const kept = await vault.listTree();
    expect(kept._tag === "Ok" && kept.value).toEqual([]);
  });

  test("each making the file: it is made one", async () => {
    const { store, elsewhere, stored, wait } = await openTasks(undefined);
    store.add("買票", null);
    elsewhere(PACK);
    await wait(SECOND);
    expect(stored().map(({ title }) => title)).toEqual(["打包", "買票"]);
  });

  test("a change that could not be written is, by itself, once the file is read again", async () => {
    const { store, elsewhere, failing, comeBack, stored, wait, told } = await openTasks(
      tasksText({ title: "訂旅館" }),
    );
    const works = failing("writeNote", TASKS);
    store.add("買票", null);
    await wait(SECOND);
    expect(told.at(-1)?._tag).toBe("NotSaved");
    works();
    elsewhere(PACK);
    await comeBack();
    await wait(SECOND);
    expect(stored().map(({ title }) => title)).toEqual(["訂旅館", "打包", "買票"]);
    expect(told.at(-1)?._tag).toBe("NotSavedOver");
  });

  /** `here` is made at 09:00, `there` on another device `minute` minutes from then. */
  const both = async (here: TaskEdit, there: TaskEdit, minute: number) => {
    const opened = await openTasks(tasksText({ title: "訂旅館" }));
    opened.store.change("訂旅館", here);
    opened.elsewhere({ task: "訂旅館", changeId: "there", set: there, minute });
    await opened.wait(SECOND);
    expect(opened.store.getSnapshot().file.tasks).toEqual(opened.stored());
    return opened;
  };

  test.each<readonly [string, TaskEdit, TaskEdit]>([
    ["its day here and its status there", { day: "2026-12-28" }, { status: "done" }],
    ["its description here and its day there", { description: "- 先問" }, { day: "2026-12-28" }],
  ])("%s: both stay", async (_, here, there) => {
    const { stands } = await both(here, there, 60);
    expect(stands("訂旅館")).toMatchObject({ ...here, ...there });
  });

  test.each<readonly [string, number, TaskEdit, TaskEdit]>([
    ["title", 60, { title: "訂民宿" }, { title: "訂青年旅館" }],
    ["description", 60, { description: "這裡寫的" }, { description: "那裡寫的" }],
    ["title", -60, { title: "訂民宿" }, { title: "訂青年旅館" }],
    ["description", -60, { description: "這裡寫的" }, { description: "那裡寫的" }],
  ])(
    "its %s on both, there %i minutes later: the later one, the earlier among its changes",
    async (_, minute, here, there) => {
      const { stands, changesOf } = await both(here, there, minute);
      const inOrder = minute > 0 ? [here, there] : [there, here];
      expect(changesOf("訂旅館")).toEqual(inOrder);
      expect(stands("訂旅館")).toMatchObject(inOrder[1] ?? {});
    },
  );

  test("deleted there: it does not come back", async () => {
    const { stands } = await both({ title: "訂民宿" }, { deleted: true }, -60);
    expect(stands("訂旅館")).toMatchObject({ title: "訂民宿", deleted: true });
  });

  test("a change made after that is the last one, with the clock here behind", async () => {
    const { store, stands, wait } = await both({ day: "2026-12-28" }, { title: "別處改的" }, 60);
    store.change("訂旅館", { title: "這裡改的" });
    await wait(SECOND);
    expect(stands("訂旅館")).toMatchObject({ title: "這裡改的", day: "2026-12-28" });
  });
});

describe("a folder tasks are linked to (連結目錄) moved in Kushi", () => {
  const GARDEN = "專案/陽台種菜";
  const FILES = { [`${GARDEN}/README.md`]: "" };
  const garden = { title: "陽台種菜", folder: GARDEN };

  test("the one above moved: subtasks and deleted tasks linked inside follow in one write, one whose name begins the same does not", async () => {
    const { moveFolder, stored, writes } = await openTasks(
      tasksText(
        garden,
        { title: "育苗", parent: "陽台種菜", folder: `${GARDEN}/育苗` },
        { title: "刪掉的", folder: "專案/舊的", deleted: true },
        { title: "別的", folder: "專案2" },
      ),
      { ...FILES, "專案2/README.md": "" },
    );
    await moveFolder("專案", "封存/專案");
    expect(stored().map(({ folder }) => folder)).toEqual([
      `封存/${GARDEN}`,
      `封存/${GARDEN}/育苗`,
      "封存/專案/舊的",
      "專案2",
    ]);
    expect(writes.filter((path) => path === TASKS)).toHaveLength(1);
  });

  test("a change not written yet is written with it, once", async () => {
    const { store, moveFolder, stored, writes, wait } = await openTasks(tasksText(garden), FILES);
    store.add("買土", null);
    await moveFolder("專案", "計畫");
    expect(stored().map(({ title, folder }) => [title, folder])).toEqual([
      ["陽台種菜", "計畫/陽台種菜"],
      ["買土", null],
    ]);
    await wait(5 * SECOND);
    expect(writes.filter((path) => path === TASKS)).toHaveLength(1);
  });

  test("a task another program linked since the file was read follows too", async () => {
    const { elsewhere, moveFolder, stored } = await openTasks(tasksText(garden), FILES);
    elsewhere(
      { task: "搬家", changeId: "made", set: { title: "搬家" }, minute: -2 },
      { task: "搬家", changeId: "linked", set: { folder: notePath("專案/搬家") }, minute: -1 },
    );
    await moveFolder("專案", "計畫");
    expect(stored().map(({ folder }) => folder)).toEqual(["計畫/陽台種菜", "計畫/搬家"]);
  });

  test("renamed to where another task's was before it went in another program: it is not that one's, and all of its own follow", async () => {
    const { elsewhere, moveFolder, stored, changesOf } = await openTasks(
      tasksText({ title: "以前的", folder: "專案/花園" }, garden),
      FILES,
    );
    elsewhere(
      { task: "別處連的", changeId: "made", set: { title: "別處連的" }, minute: -2 },
      { task: "別處連的", changeId: "linked", set: { folder: notePath(GARDEN) }, minute: -1 },
    );
    await moveFolder(GARDEN, "專案/花園");
    expect(stored().map(({ folder }) => folder)).toEqual([null, "專案/花園", "專案/花園"]);
    expect(changesOf("以前的")).toEqual([{ folder: null }]);
  });

  test("changed in case alone", async () => {
    const { moveFolder, stands } = await openTasks(tasksText({ title: "練琴", folder: "piano" }), {
      "piano/README.md": "",
    });
    await moveFolder("piano", "Piano");
    expect(stands("練琴").folder).toBe("Piano");
  });

  test.each([
    ["cannot be read", '{ 壞了 "folder":"專案/陽台種菜"'],
    ["is of a newer Kushi", tasksText(garden).replace(/"version":\s*\d+/, '"version": 99')],
  ])("a tasks file that %s is left as it is, and nothing is told of it", async (_, text) => {
    const { vault, moveFolder, wait, told } = await openTasks(text, FILES);
    expect(await moveFolder("專案", "計畫")).toBeUndefined();
    await wait(5 * SECOND);
    expect(vault.textOf(TASKS)).toBe(text);
    expect(told).toEqual([]);
  });
});
