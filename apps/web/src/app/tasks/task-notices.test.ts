// What the app says, and has to press, for all that the workflows of the tasks
// (任務庫) tell of, and for all that linking one to a folder (連結目錄) comes to.
import { expect, test } from "vitest";
import { createAutosaveGroup } from "@kushi/core/core/saving/index.ts";
import { createManualClock } from "@kushi/core/core/saving/manual-clock.ts";
import {
  addTask,
  emptyTasksFile,
  NewerTasksFile,
  type Task,
  UnreadableTasksFile,
} from "@kushi/core/core/tasks/index.ts";
import { createMemoryVault } from "@kushi/core/core/vault/memory-vault.ts";
import { notePath } from "@kushi/core/core/vault/vault-contract.ts";
import { err, ok, panic } from "@kushi/core/lib/result/index.ts";
import type { WhyNotAgain, WhyNotLinked } from "@kushi/core/workflows/tasks/link-folder.ts";
import type { TaskNews } from "@kushi/core/workflows/tasks/task-news.ts";
import { createNotices, type Notices } from "../notice/notices.ts";
import { deleteTask, dismissDeleted, sayDeleted } from "./delete-task.ts";
import {
  dismissNotLinked,
  dismissNotMovedIn,
  sayNotLinked,
  sayNotMovedIn,
  sayUnlinked,
} from "./folder-notices.ts";
import { taskNoticesIn } from "./task-notices.ts";
import { createTaskStore } from "./task-store.ts";

const FOLDER = notePath("專案/陽台種菜");
const path = notePath(`${FOLDER}/README.md`);
const taskCalled = (title: string): Task => {
  const made = { at: new Date(2026, 11, 23), changeId: "c-1" };
  const [task] = addTask(emptyTasksFile, { id: `t-${title}`, title, day: null }, made).tasks;
  return { ...(task ?? panic("no task")), folder: FOLDER };
};
const task = taskCalled("陽台種菜");
const other = taskCalled("訂旅館");

/** What is on screen once `say` has said what it says, and what its buttons did. */
const shownFor = (say: (notices: Notices, did: (what: string) => () => void) => void) => {
  const notices = createNotices(createManualClock());
  const done: string[] = [];
  say(notices, (what) => () => void done.push(what));
  return {
    notices,
    done,
    list: () =>
      notices.list().map(({ text, tone, stays = false, actions = [] }) => {
        const buttons = actions.map(({ label }) => label);
        return { text, tone, stays, buttons };
      }),
    press: (label: string) =>
      (
        notices
          .list()
          .flatMap(({ actions = [] }) => actions)
          .find((action) => action.label === label) ?? panic(`no button ${label}`)
      ).run(),
  };
};
/** The one notice on screen: none of these is said to stay (`stays`). */
const notice = (tone: "info" | "warn" | "danger", text: string, ...buttons: readonly string[]) => [
  { text, tone, stays: false, buttons },
];

const COPY = notePath(".kushi/tasks（Kushi 衝突 12-23 09.00）.json");

test.each<readonly [string, TaskNews, ReturnType<typeof notice>]>([
  [
    "not saved",
    { _tag: "SaveFailed", tryAgain: () => undefined, drop: undefined },
    notice("danger", "任務的修改沒有存進去。", "再試一次"),
  ],
  [
    "not saved, with nothing trying again can do",
    { _tag: "SaveFailed", tryAgain: () => undefined, drop: () => undefined },
    notice("danger", "任務的修改沒有存進去。", "再試一次", "放棄修改"),
  ],
  [
    "kept in a copy",
    { _tag: "KeptInCopy", copy: COPY },
    notice("warn", `任務檔案在別的地方被改過，現在不能修改。這裡的任務另存成「${COPY}」。`, "關閉"),
  ],
  [
    "back without its folder",
    { _tag: "BackWithoutFolder", task, other },
    notice(
      "warn",
      "「陽台種菜」復原了，但「專案/陽台種菜」已經連結「訂旅館」，所以沒有連結目錄。",
      "關閉",
    ),
  ],
])("%s", (_, news, expected) => {
  const { list, press } = shownFor((notices) => taskNoticesIn(notices)(news));
  expect(list()).toEqual(expected);
  if (news._tag === "SaveFailed") return;
  press("關閉");
  expect(list()).toEqual([]);
});

test("not saved: each button does its own, and it goes once that is over", () => {
  const { list, press, done, notices } = shownFor((all, did) =>
    taskNoticesIn(all)({ _tag: "SaveFailed", tryAgain: did("again"), drop: did("drop") }),
  );
  press("再試一次");
  press("放棄修改");
  expect(done).toEqual(["again", "drop"]);
  expect(list()).toHaveLength(1);
  taskNoticesIn(notices)({ _tag: "SaveFailureOver" });
  expect(list()).toEqual([]);
});

const NEWER = "這裡的任務是較新版本的 Kushi 存的，";
/** Each reason, and its words. */
const REASONS: readonly (readonly [string, WhyNotLinked])[] = [
  [`找不到「${path}」。`, { _tag: "NoteNotFound", path }],
  [`讀不懂「${path}」的內容。`, { _tag: "NoteNotText", path }],
  [`讀不到「${path}」。`, { _tag: "NoteNotRead", path }],
  [`「${path}」一直在別的地方被修改。`, { _tag: "NoteKeepsChanging", path }],
  [`「${path}」加上說明就太大了。`, { _tag: "NoteTooLarge", path }],
  [`「${path}」寫不進去。`, { _tag: "NoteNotWritten", path }],
  [`「${path}」還有沒存進去的修改。`, { _tag: "NoteUnsaved", path }],
  [`「${path}」建立不了：路徑上有同名的檔案。`, { _tag: "NameInTheWay", path }],
  ["讀不到範本「範本/專案」。", { _tag: "TemplateNotRead", template: notePath("範本/專案.md") }],
  ["任務還沒讀完。", { _tag: "TasksOff", off: { _tag: "NotRead" } }],
  ["沒辦法讀取任務。", { _tag: "TasksOff", off: { _tag: "ReadFailed" } }],
  [
    `${NEWER}現在只能看。更新 Kushi 之後就能修改。`,
    { _tag: "TasksOff", off: new NewerTasksFile(99, emptyTasksFile) },
  ],
  [
    `${NEWER}這個版本讀不懂。更新 Kushi 之後就能用。`,
    { _tag: "TasksOff", off: new NewerTasksFile(99, undefined) },
  ],
  [
    "讀不懂任務檔案「.kushi/tasks.json」：不是完整的 JSON。Kushi 不會改動它，修好之後再試一次。",
    { _tag: "TasksOff", off: new UnreadableTasksFile({ _tag: "NotJson" }) },
  ],
  ["任務現在不能修改。", { _tag: "TasksReadOnly" }],
  ["這個任務已經刪除了。", { _tag: "TaskDeleted" }],
  ["「訂旅館」已經連結這個目錄。", { _tag: "LinkedTo", other }],
  ["主筆記要在一個目錄裡。", { _tag: "NeedsFolder" }],
];

test.each(REASONS)("not linked: %s", (words, why) => {
  const { list } = shownFor((notices, did) => sayNotLinked(notices, task, why, did("again")));
  expect(list()).toEqual(
    notice("danger", `「陽台種菜」沒有連結目錄，說明還在任務裡。${words}`, "再試一次", "關閉"),
  );
});

test("not linked: 再試一次 does, and it goes by 關閉 or as it is tried", () => {
  const said = () =>
    shownFor((notices, did) => sayNotLinked(notices, task, { _tag: "TaskDeleted" }, did("again")));
  const { press, done, list } = said();
  press("再試一次");
  expect(done).toEqual(["again"]);
  press("關閉");
  expect(list()).toEqual([]);
  const tried = said();
  dismissNotLinked(tried.notices);
  expect(tried.list()).toEqual([]);
});

test("a description not moved in", () => {
  const why = { _tag: "NoteNotWritten", path } as const;
  const said = () => shownFor((notices) => sayNotMovedIn(notices, task, why));
  const { press, list } = said();
  expect(list()).toEqual(
    notice("danger", `「陽台種菜」的說明沒有搬進主筆記。「${path}」寫不進去。`, "關閉"),
  );
  press("關閉");
  expect(list()).toEqual([]);
  const tried = said();
  dismissNotMovedIn(tried.notices);
  expect(tried.list()).toEqual([]);
});

const NOT_UNDONE = notice("warn", "「陽台種菜」沒有復原，任務現在不能修改。", "再試一次", "關閉");

test("unlinked: 復原 links it again, and nothing more is said", () => {
  const { list, press, done } = shownFor((notices, did) =>
    sayUnlinked(notices, {
      ...{ task, folder: FOLDER },
      linkAgain: () => ok(did("linked")()),
    }),
  );
  expect(list()).toEqual(
    notice("info", "「陽台種菜」不再連結「專案/陽台種菜」，檔案都還在。", "復原"),
  );
  press("復原");
  expect(done).toEqual(["linked"]);
  expect(list()).toEqual([]);
});

test.each<readonly [string, WhyNotAgain]>([
  ["它已經連結「訂旅館」。", { _tag: "FolderLinked", other }],
  ["任務已經連結「專案/菜園」。", { _tag: "TaskLinked", folder: notePath("專案/菜園") }],
  ["找不到這個目錄，可能被搬走或刪掉了。", { _tag: "FolderGone" }],
])("unlinked, and not linked again: %s", (words, why) => {
  const { list, press } = shownFor((notices) =>
    sayUnlinked(notices, { task, folder: FOLDER, linkAgain: () => err(why) }),
  );
  press("復原");
  expect(list()).toEqual(
    notice("warn", `「陽台種菜」沒有重新連結「專案/陽台種菜」：${words}`, "關閉"),
  );
  press("關閉");
  expect(list()).toEqual([]);
});

test("unlinked, and not linked again, the tasks not to be changed: it can be tried again", () => {
  const { list, press } = shownFor((notices) =>
    sayUnlinked(notices, {
      ...{ task, folder: FOLDER },
      linkAgain: () => err({ _tag: "TasksReadOnly" }),
    }),
  );
  press("復原");
  expect(list()).toEqual(NOT_UNDONE);
  press("再試一次");
  expect(list()).toEqual(NOT_UNDONE);
  press("關閉");
  expect(list()).toEqual([]);
});

/** `task` deleted with `below` others; 復原 brings it back once `works`. */
const deletedWith = (below: number, works: () => boolean = () => true) =>
  shownFor((notices, did) =>
    sayDeleted(
      notices,
      { task, below, made: new Map(), takeOver: () => undefined, undo: works },
      did("undone"),
    ),
  );

test("deleted: it says so, with how many below it went too", () => {
  expect(deletedWith(0).list()).toEqual(notice("info", "已刪除「陽台種菜」", "復原"));
  expect(deletedWith(5).list()).toEqual(
    notice("info", "已刪除「陽台種菜」和底下 5 個任務", "復原"),
  );
  const { notices, list } = deletedWith(0);
  dismissDeleted(notices, task.id);
  expect(list()).toEqual([]);
});

test("deleted and brought back, its folder linked to another by then: that is said", async () => {
  const clock = createManualClock();
  const vault = createMemoryVault({ name: "筆記庫", files: {} });
  const autosaves = createAutosaveGroup();
  const { notices, list, press } = shownFor(() => undefined);
  const store = createTaskStore({ vault, clock, autosaves, notices });
  await store.read();
  const add = (title: string) => store.add(title, null) ?? panic(`${title} is not added`);
  const [id, otherId] = [add("陽台種菜"), add("訂旅館")];
  store.change(id, { folder: FOLDER });
  const now = store.getSnapshot().file.tasks.find((one) => one.id === id) ?? panic("no task");
  deleteTask(store, notices, now, "row");
  store.change(otherId, { folder: FOLDER });
  press("復原");
  expect(list()).toEqual(
    notice(
      "warn",
      "「陽台種菜」復原了，但「專案/陽台種菜」已經連結「訂旅館」，所以沒有連結目錄。",
      "關閉",
    ),
  );
});

test("deleted, and not brought back, the tasks not to be changed: it can be tried again", () => {
  let isOn = false;
  const { list, press, done } = deletedWith(0, () => isOn);
  press("復原");
  expect(list()).toEqual(NOT_UNDONE);
  expect(done).toEqual([]);
  isOn = true;
  press("再試一次");
  expect(list()).toEqual([]);
  expect(done).toEqual(["undone"]);
});
