// Linking a task to a folder (連結目錄): its description moves to the folder's
// main note (主筆記), whatever fails, or is done elsewhere, on the way.
import { describe, expect, test } from "vitest";
import { notePath } from "../../core/vault/vault-contract.ts";
import { panic } from "../../lib/result/index.ts";
import { TASKS } from "../../sync/tasks-file-testing.ts";
import { type LinkChoice, moveDescription, unlinkFolder } from "./link-folder.ts";
import { openTasks, type TaskThere, tasksText } from "./tasks-testing.ts";

const FOLDER = "專案/陽台種菜";
const README = notePath(`${FOLDER}/README.md`);
const PLAN = notePath(`${FOLDER}/計畫.md`);
const DESCRIPTION = "想吃到自己種的菜。\n先看 [日照](./資料/日照.md)。";
/** The same as it is to be in a note in the folder: the link points to the same note from there. */
const MOVED = "想吃到自己種的菜。\n先看 [日照](../../資料/日照.md)。\n";

const garden: TaskThere = { title: "陽台種菜", description: DESCRIPTION };
const other: TaskThere = { title: "訂旅館" };
const opened = (
  files: Readonly<Record<string, string>> = {},
  tasks: readonly TaskThere[] = [garden, other],
) => openTasks(tasksText(...tasks), { "資料/日照.md": "", ...files });

const NEW: LinkChoice = { mainNote: README, make: { template: undefined, isNewFolder: true } };
/** A new main note, in a folder there is. */
const NEW_NOTE: LinkChoice = {
  mainNote: README,
  make: { template: undefined, isNewFolder: false },
};
const THERE: LinkChoice = { mainNote: README };
/** The other task is linked to the folder, on another device. */
const LINKED_THERE = {
  ...{ task: "訂旅館", changeId: "linked-there", minute: -1 },
  set: { folder: notePath(FOLDER) },
};
const LINKED = { folder: FOLDER, description: "" };
const NOT_LINKED = { folder: null, description: DESCRIPTION };

describe("a new folder", () => {
  test("its main note starts from the template, the description after it, a blank line between", async () => {
    const { vault, link, stands } = await opened({
      "範本/專案.md": "## 為什麼\n\n開始於 {{date}}\n",
    });
    const template = notePath("範本/專案.md");
    const { mainNote } = await link("陽台種菜", {
      mainNote: README,
      make: { template, isNewFolder: true },
    });
    expect(mainNote).toBe(README);
    expect(vault.textOf(README)).toBe(`## 為什麼\n\n開始於 2026-12-23\n\n${MOVED}`);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
  });

  test("not made, nothing is linked and the description stays; tried again, it is there once", async () => {
    const { vault, failing, link, stands } = await opened();
    const works = failing("createNote", README);
    const { why, again } = await link("陽台種菜", NEW);
    expect(why).toEqual({ _tag: "NoteNotWritten", path: README });
    expect(stands("陽台種菜")).toMatchObject(NOT_LINKED);
    works();
    await link("陽台種菜", again ?? panic("nothing to try again"));
    expect(stands("陽台種菜")).toMatchObject(LINKED);
    expect(vault.textOf(README)).toBe(MOVED);
  });

  test.each(["", "，順便種香草"])(
    "made, but the tasks broken meanwhile: nothing is lost, and tried again it has the description of then, once (with %j added)",
    async (added) => {
      const { vault, justBefore, link, stands } = await opened();
      const text = vault.textOf(TASKS) ?? panic("no tasks");
      justBefore("createNote", README, () => vault.writeOutside(TASKS, "{ 壞了"));
      const { mainNote, why, again } = await link("陽台種菜", NEW);
      expect(mainNote).toBeUndefined();
      expect(why).toMatchObject({ _tag: "TasksOff", off: { _tag: "UnreadableTasksFile" } });
      vault.writeOutside(TASKS, text.replaceAll("種的菜。", `種的菜。${added}`));
      await link("陽台種菜", again ?? panic("nothing to try again"));
      expect(stands("陽台種菜")).toMatchObject(LINKED);
      expect(vault.textOf(README)).toBe(MOVED.replace("種的菜。", `種的菜。${added}`));
    },
  );

  test("made for a task with no description, the tasks broken meanwhile, is the one gone on with", async () => {
    const { vault, justBefore, link, stands } = await opened({}, [{ title: "陽台種菜" }]);
    const text = vault.textOf(TASKS) ?? panic("no tasks");
    justBefore("createNote", README, () => vault.writeOutside(TASKS, "{ 壞了"));
    const { again } = await link("陽台種菜", NEW);
    vault.writeOutside(TASKS, text);
    await link("陽台種菜", again ?? panic("nothing to try again"));
    expect(stands("陽台種菜").folder).toBe(FOLDER);
    expect(vault.textOf(`${FOLDER} 2/README.md`)).toBeUndefined();
  });

  test.each([
    ["with a main note", README],
    ["with other files", notePath(`${FOLDER}/別的.md`)],
  ])("that has appeared since, %s, is left alone: this one gets a number", async (_, path) => {
    const { vault, link, stands } = await opened();
    vault.writeOutside(path, "別人的\n");
    const { mainNote } = await link("陽台種菜", NEW);
    expect(mainNote).toBe(`${FOLDER} 2/README.md`);
    expect(stands("陽台種菜").folder).toBe(`${FOLDER} 2`);
    expect(vault.textOf(path)).toBe("別人的\n");
    expect(vault.textOf(`${FOLDER} 2/README.md`)).toBe(MOVED);
  });
});

describe("with the vault never done listing", () => {
  /** A vault whose listings are asked for and not done. */
  const unlisted = async (files: Readonly<Record<string, string>> = {}) => {
    const all = await opened(files);
    Object.assign(all.listing, { list: () => new Promise(() => undefined) });
    return all;
  };

  test("a task is linked to a new folder, which is listed with its main note by then", async () => {
    const { vault, listing, link, stands } = await unlisted();
    const { mainNote } = await link("陽台種菜", NEW);
    expect(mainNote).toBe(README);
    expect(vault.textOf(README)).toBe(MOVED);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
    expect(listing.folders()).toContain(FOLDER);
    const file = listing.noteListFiles()?.find(({ path }) => path === README);
    expect([file?.version, file?.modifiedAt]).not.toContain(undefined);
  });

  test("a folder that has appeared since is still left alone", async () => {
    const { vault, link } = await unlisted();
    vault.writeOutside(`${FOLDER}/別的.md`, "別人的\n");
    const { mainNote } = await link("陽台種菜", NEW);
    expect(mainNote).toBe(`${FOLDER} 2/README.md`);
  });

  test("a main note that has appeared since in the folder chosen is listed by then, too", async () => {
    const { vault, listing, link } = await unlisted({ [PLAN]: "" });
    vault.writeOutside(README, "別人的\n");
    await link("陽台種菜", NEW_NOTE);
    expect(vault.textOf(README)).toBe(`別人的\n\n${MOVED}`);
    expect(listing.noteListFiles()?.map(({ path }) => path)).toContain(README);
  });

  test("a task is linked to a folder there, its main note not open", async () => {
    const { vault, services, link, stands } = await unlisted({ [README]: "原本的內容\n" });
    Object.assign(services.comingBack, { runAfresh: () => new Promise(() => undefined) });
    await link("陽台種菜", THERE);
    expect(vault.textOf(README)).toBe(`原本的內容\n\n${MOVED}`);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
  });
});

test("a vault that cannot tell what one folder holds is listed for it", async () => {
  const { vault, services, link } = await opened();
  Object.assign(services.vault, { namesIn: undefined });
  vault.writeOutside(`${FOLDER}/別的.md`, "別人的\n");
  expect((await link("陽台種菜", NEW)).mainNote).toBe(`${FOLDER} 2/README.md`);
});

describe("told to the Diagnostic Log (診斷紀錄)", () => {
  const linkedEvents = ({ recorder }: Awaited<ReturnType<typeof opened>>) =>
    recorder.events.filter(({ _tag }) => _tag === "FolderLinked");

  test("a link to a new folder, with what it took", async () => {
    const all = await opened();
    await all.link("陽台種菜", NEW);
    expect(linkedEvents(all)).toMatchObject([
      {
        ...{ outcome: "linked", how: "newFolder", path: { path: README } },
        steps: { tasks: 0, place: 0, write: 0, link: 0 },
      },
    ]);
  });

  test("one that failed, with why", async () => {
    const all = await opened();
    all.failing("createNote", README);
    await all.link("陽台種菜", NEW);
    expect(linkedEvents(all)).toMatchObject([{ outcome: "failed", error: "NoteNotWritten" }]);
  });
});

describe("a folder already there", () => {
  test("its main note gets the description at its end", async () => {
    const { vault, link, stands } = await opened({ [README]: "原本的內容\n" });
    const { mainNote } = await link("陽台種菜", THERE);
    expect(mainNote).toBe(README);
    expect(vault.textOf(README)).toBe(`原本的內容\n\n${MOVED}`);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
    // Which change's description went, for one written meanwhile not to be taken for it.
    expect(stands("陽台種菜").changes.at(-1)?.movedDescription).toBe("had-陽台種菜");
  });

  test("with none, a new one is made in it", async () => {
    const { vault, link, stands } = await opened({ [PLAN]: "計畫內容\n" });
    const { mainNote } = await link("陽台種菜", NEW_NOTE);
    expect(mainNote).toBe(README);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
    expect([vault.textOf(README), vault.textOf(PLAN)]).toEqual([MOVED, "計畫內容\n"]);
  });

  test("whose main note cannot be written: nothing is linked and the description stays", async () => {
    const { vault, failing, link, stands } = await opened({ [README]: "原本的內容\n" });
    failing("writeNote", README);
    const { mainNote, why } = await link("陽台種菜", THERE);
    expect(mainNote).toBeUndefined();
    expect(why).toEqual({ _tag: "NoteNotWritten", path: README });
    expect(vault.textOf(README)).toBe("原本的內容\n");
    expect(stands("陽台種菜")).toMatchObject(NOT_LINKED);
  });

  test("whose main note is being typed in: that is written first; not to be written, nothing is linked", async () => {
    const { vault, failing, typeIn, link, stands } = await opened({ [README]: "原本的內容\n" });
    const works = failing("writeNote", README);
    typeIn(README, "剛打的");
    const { why } = await link("陽台種菜", THERE);
    expect(why).toEqual({ _tag: "NoteUnsaved", path: README });
    expect(stands("陽台種菜")).toMatchObject(NOT_LINKED);
    works();
    await link("陽台種菜", THERE);
    expect(vault.textOf(README)).toBe(`剛打的原本的內容\n\n${MOVED}`);
    expect(stands("陽台種菜")).toMatchObject(LINKED);
  });

  test.each([NEW_NOTE, THERE])(
    "another task's by now, it is not linked, and no file changes (%#)",
    async (choice) => {
      const { vault, elsewhere, link, stands } = await opened({ [PLAN]: "計畫\n" });
      elsewhere(LINKED_THERE);
      const { why } = await link("陽台種菜", choice);
      expect(why).toMatchObject({ _tag: "LinkedTo", other: { title: "訂旅館" } });
      expect([vault.textOf(README), vault.textOf(PLAN)]).toEqual([undefined, "計畫\n"]);
      expect(stands("陽台種菜")).toMatchObject(NOT_LINKED);
    },
  );

  test("of two tasks, the first one can have a new main note made in it, not the other", async () => {
    const { vault, link, stands } = await opened({ [PLAN]: "計畫\n" }, [
      { title: "後連的", folder: FOLDER, minute: -8000 },
      { title: "先連的", folder: FOLDER, minute: -9000 },
    ]);
    const second = await link("後連的", NEW_NOTE);
    expect(second.why).toMatchObject({ _tag: "LinkedTo", other: { title: "先連的" } });
    expect(vault.textOf(README)).toBeUndefined();
    expect((await link("先連的", NEW_NOTE)).mainNote).toBe(README);
    expect([vault.textOf(README), vault.textOf(PLAN)]).toEqual(["", "計畫\n"]);
    expect(stands("先連的").folder).toBe(FOLDER);
  });

  test("with one in another case that was not listed yet, that is it: no second one is made", async () => {
    const { vault, link } = await opened({ [PLAN]: "" });
    const there = notePath(`${FOLDER}/Readme.md`);
    vault.writeOutside(there, "別人的\n");
    expect((await link("陽台種菜", NEW_NOTE)).mainNote).toBe(there);
    expect(vault.textOf(there)).toBe(`別人的\n\n${MOVED}`);
    expect(vault.textOf(README)).toBeUndefined();
  });

  test("with one in another case that appears before it is tried again, that is it", async () => {
    const { vault, failing, link } = await opened({ [PLAN]: "" });
    const works = failing("createNote", README);
    const { again } = await link("陽台種菜", NEW_NOTE);
    works();
    const there = notePath(`${FOLDER}/Readme.md`);
    vault.writeOutside(there, "別人的\n");
    const second = await link("陽台種菜", again ?? panic("nothing to try again"));
    expect(second.mainNote).toBe(there);
    expect(vault.textOf(README)).toBeUndefined();
  });
});

describe("while a task is being linked", () => {
  test("it is said to be, until that is over, and is not linked a second time", async () => {
    const { store, justBefore, link, stands } = await opened();
    const seen: boolean[] = [];
    let second: ReturnType<typeof link> | undefined;
    const isBeingLinked = () => store.getSnapshot().beingLinked.has("陽台種菜");
    justBefore("createNote", README, () => {
      seen.push(isBeingLinked());
      second = link("陽台種菜", { ...NEW, mainNote: notePath("別處/README.md") });
    });
    await link("陽台種菜", NEW);
    expect(await second).toEqual({ mainNote: undefined, why: undefined, again: undefined });
    expect([...seen, isBeingLinked()]).toEqual([true, false]);
    expect(stands("陽台種菜").folder).toBe(FOLDER);
  });

  test("the folder linked to another task on another device, it is not linked", async () => {
    const { elsewhere, justBefore, link, stands } = await opened();
    justBefore("createNote", README, () => elsewhere(LINKED_THERE));
    const { mainNote, why } = await link("陽台種菜", NEW);
    expect(mainNote).toBeUndefined();
    expect(why).toMatchObject({ _tag: "LinkedTo", other: { title: "訂旅館" } });
    expect(stands("陽台種菜")).toMatchObject(NOT_LINKED);
    expect(stands("訂旅館").folder).toBe(FOLDER);
  });

  test("its description written on another device: that stays, and the change that links it does not say it was moved", async () => {
    const { vault, elsewhere, justBefore, link, stands } = await opened();
    const edit = { task: "陽台種菜", changeId: "wrote-there", minute: -1 };
    justBefore("createNote", README, () => elsewhere({ ...edit, set: { description: "先買土" } }));
    await link("陽台種菜", NEW);
    expect(stands("陽台種菜")).toMatchObject({ folder: FOLDER, description: "先買土" });
    expect(stands("陽台種菜").changes.at(-1)).toMatchObject({ set: { folder: FOLDER } });
    expect(stands("陽台種菜").changes.at(-1)).not.toHaveProperty("movedDescription");
    expect(vault.textOf(README)).toBe(MOVED);
  });

  test("deleted on another device, it is not linked", async () => {
    const { elsewhere, justBefore, link, stands } = await opened();
    const edit = { task: "陽台種菜", changeId: "deleted-there", minute: -1 };
    justBefore("createNote", README, () => elsewhere({ ...edit, set: { deleted: true } }));
    expect((await link("陽台種菜", NEW)).why).toEqual({ _tag: "TaskDeleted" });
    expect(stands("陽台種菜").folder).toBeNull();
  });
});

describe("a description a linked task was given since, moved in (搬進主筆記)", () => {
  const linked: TaskThere = { ...garden, folder: FOLDER };

  test("not written into the main note, it stays in the task", async () => {
    const { vault, services, failing, stands } = await opened({ [README]: "內文\n" }, [linked]);
    failing("writeNote", README);
    const moved = await moveDescription(services, "陽台種菜", README);
    expect(moved).toMatchObject({ error: { why: { _tag: "NoteNotWritten", path: README } } });
    expect(vault.textOf(README)).toBe("內文\n");
    expect(stands("陽台種菜").description).toBe(DESCRIPTION);
  });

  test("the tasks broken meanwhile, it is told; moved in again, it is there once", async () => {
    const { vault, services, justBefore, comeBack, stands } = await opened({ [README]: "內文\n" }, [
      linked,
    ]);
    const text = vault.textOf(TASKS) ?? panic("no tasks");
    justBefore("writeNote", README, () => vault.writeOutside(TASKS, "{ 壞了"));
    const moved = await moveDescription(services, "陽台種菜", README);
    expect(moved).toMatchObject({ error: { why: { _tag: "TasksReadOnly" } } });
    vault.writeOutside(TASKS, text);
    await comeBack();
    expect((await moveDescription(services, "陽台種菜", README))._tag).toBe("Ok");
    await services.store.flush();
    expect(vault.textOf(README)).toBe(`內文\n\n${MOVED}`);
    expect(stands("陽台種菜").description).toBe("");
  });
});

describe("unlinked (取消連結目錄), and linked again", () => {
  const unlinked = async () => {
    const all = await opened({ [README]: "內文\n" }, [
      { title: "陽台種菜", folder: FOLDER },
      other,
    ]);
    const { store, listing, wait } = all;
    const task = store.getSnapshot().file.tasks.find(({ id }) => id === "陽台種菜");
    const done = unlinkFolder(store, listing, task ?? panic("no task"));
    await wait(0);
    return { ...all, ...(done ?? panic("it is not unlinked")) };
  };
  const link = { task: "陽台種菜", changeId: "x", minute: 1 };

  test("no file is touched, and the folder is its again", async () => {
    const { linkAgain, vault, changesOf, wait } = await unlinked();
    expect(changesOf("陽台種菜")).toEqual([{ folder: null }]);
    expect(linkAgain()._tag).toBe("Ok");
    await wait(1000);
    expect(changesOf("陽台種菜")).toEqual([{ folder: null }, { folder: FOLDER }]);
    expect(vault.textOf(README)).toBe("內文\n");
  });

  test.each<readonly [string, (all: Awaited<ReturnType<typeof unlinked>>) => void, object]>([
    [
      "the folder another task's by then",
      ({ elsewhere }) => elsewhere(LINKED_THERE),
      { _tag: "FolderLinked", other: { title: "訂旅館" } },
    ],
    [
      "the task linked to another by then",
      ({ elsewhere }) => elsewhere({ ...link, set: { folder: notePath("專案/菜園") } }),
      { _tag: "TaskLinked", folder: "專案/菜園" },
    ],
    ["the folder gone by then", ({ vault }) => vault.deleteOutside(README), { _tag: "FolderGone" }],
    [
      "the tasks broken by then",
      ({ vault }) => vault.writeOutside(TASKS, "{ 壞了"),
      { _tag: "TasksReadOnly" },
    ],
  ])("%s: it is not, and why is told", async (_, change, why) => {
    const all = await unlinked();
    change(all);
    await all.comeBack();
    const { file } = all.store.getSnapshot();
    expect(all.linkAgain()).toMatchObject({ _tag: "Err", error: why });
    expect(all.store.getSnapshot().file).toBe(file);
  });
});
