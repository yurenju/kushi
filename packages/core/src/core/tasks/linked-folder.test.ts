import { describe, expect, test } from "vitest";
import { panic } from "../../lib/result/index.ts";
import { type NotePath, parseNotePath } from "../vault/index.ts";
import {
  descriptionWithin,
  folderNameFor,
  isMainNoteName,
  linkedTasksIn,
  mainNotesIn,
  mainNoteTitlesIn,
  otherFilesIn,
  taskOfMainNote,
  withDescription,
  withoutDescription,
} from "./linked-folder.ts";
import { mergeTasks } from "./merge.ts";
import {
  addTask,
  changeTask,
  descriptionChangeOf,
  emptyTasksFile,
  type TaskEdit,
  taskOf,
  type TasksFile,
} from "./task.ts";
import { writeTasksFile } from "./tasks-file.ts";
import { asList, asRecord, read } from "./tasks-file-testing.ts";

const pathOf = (raw: string): NotePath => {
  const parsed = parseNotePath(raw);
  return parsed._tag === "Ok" ? parsed.value : panic("not a path");
};
const at = (time: string) => new Date(`2026-12-23T${time}:00.000Z`);
const edit = (file: TasksFile, id: string, set: TaskEdit, time: string, changeId = `at-${time}`) =>
  changeTask(file, id, set, { at: at(time), changeId });
const two = ["A", "B"].reduce(
  (file, id) =>
    addTask(file, { id, title: id, day: null }, { at: at("09:00"), changeId: `made-${id}` }),
  emptyTasksFile,
);
const BALCONY = pathOf("專案/陽台種菜");
const taskIn = (file: TasksFile, id: string) =>
  file.tasks.find((task) => task.id === id) ?? panic(`no ${id}`);
const linkedTo = (file: TasksFile, folder = BALCONY) =>
  linkedTasksIn(file)
    .linkedTo(folder)
    .map(({ id }) => id);

describe("a task's linked folder (連結目錄)", () => {
  test("is one value of a change, with the description it takes over, until it is let go of", () => {
    const written = edit(two, "A", { description: "先量長寬" }, "10:00");
    const linked = edit(written, "A", { folder: BALCONY, description: "" }, "10:01");
    expect(taskIn(linked, "A")).toMatchObject({ folder: BALCONY, description: "" });
    expect(taskIn(linked, "A").changes.at(-1)?.set).toEqual({ folder: BALCONY, description: "" });
    expect(edit(linked, "A", { folder: BALCONY }, "10:02")).toBe(linked);
    expect(taskIn(edit(linked, "A", { folder: null }, "10:03"), "A").folder).toBeNull();
  });

  test("is written beside the changes only while there is one, and read back; the version stays", () => {
    expect(writeTasksFile(two)).not.toContain("folder");
    const text = writeTasksFile(edit(two, "A", { folder: BALCONY }, "10:00"));
    const file = asRecord(JSON.parse(text));
    expect(asRecord(asList(file["tasks"])[0])).toMatchObject({ folder: "專案/陽台種菜" });
    expect(file["version"]).toBe(1);
    expect(writeTasksFile(read(text))).toBe(text);
  });

  test.each([["../外面"], ["專案//陽台"], [""], [7], [{ path: "專案" }]])(
    "%j, which is no path, links to nothing, keeps every task, and is written back",
    (folder) => {
      const text = JSON.stringify({
        version: 1,
        tasks: [
          {
            id: "t-1",
            changes: [
              { id: "c-1", at: "2026-12-23T09:00:00.000Z", set: { title: "甲", folder } },
              { id: "c-2", at: "2026-12-23T09:01:00.000Z", set: { status: "done" } },
            ],
          },
        ],
      });
      const file = read(text);
      expect(taskIn(file, "t-1")).toMatchObject({
        title: "甲",
        status: "done",
        folder: null,
      });
      const [task] = asList(asRecord(JSON.parse(writeTasksFile(file)))["tasks"]);
      expect(asList(asRecord(task)["changes"])[0]).toMatchObject({ set: { folder } });
      expect(asRecord(task)).not.toHaveProperty("folder");
    },
  );
});

test("a folder that is no path, set after one that is, lets go of that one, and is written back", () => {
  const change = (id: string, set: object) => ({ id, at: `2026-12-23T09:00:0${id}.000Z`, set });
  const changes = [
    change("1", { title: "甲", folder: "專案" }),
    change("2", { folder: "../外面" }),
  ];
  const text = JSON.stringify({ version: 1, tasks: [{ id: "A", changes }] });
  const file = read(text);
  expect(taskIn(file, "A").folder).toBeNull();
  expect(linkedTasksIn(file).folders).toEqual([]);
  const [task] = asList(asRecord(JSON.parse(writeTasksFile(file)))["tasks"]);
  expect(asList(asRecord(task)["changes"]).at(-1)).toMatchObject({ set: { folder: "../外面" } });
});

describe("the description moved to the main note", () => {
  const written = edit(two, "A", { description: "先量長寬" }, "08:55", "typed");
  /** 連結目錄, the description `typed` having gone to the main note. */
  const link = (file: TasksFile, time = "10:00", moved = "typed") =>
    changeTask(file, "A", { folder: BALCONY }, { at: at(time), changeId: `link-${time}` }, moved);

  test("is blank, the change that did it saying which change of it was moved", () => {
    const linked = link(written);
    expect(taskIn(linked, "A")).toMatchObject({ folder: BALCONY, description: "" });
    const text = writeTasksFile(linked);
    const [task] = asList(asRecord(JSON.parse(text))["tasks"]);
    // As an older Kushi, which does not know the field, is to take it.
    expect(asList(asRecord(task)["changes"]).at(-1)).toMatchObject({
      set: { folder: BALCONY, description: "" },
      movedDescription: "typed",
    });
    expect(writeTasksFile(read(text))).toBe(text);
    expect(read(text)).toEqual(linked);
  });

  test("written on another device before that, but not known here then, it is there again", () => {
    const phone = edit(written, "A", { description: "先買土" }, "09:30", "phone");
    for (const merged of [mergeTasks(link(written), phone), mergeTasks(phone, link(written))]) {
      expect(taskIn(merged, "A")).toMatchObject({ folder: BALCONY, description: "先買土" });
      // 搬進主筆記 of that.
      const moved = changeTask(merged, "A", {}, { at: at("11:00"), changeId: "in" }, "phone");
      expect(taskIn(moved, "A")).toMatchObject({ folder: BALCONY, description: "" });
      expect(taskIn(mergeTasks(moved, phone), "A").description).toBe("");
    }
  });

  test("that none was moved of leaves one written meanwhile there", () => {
    const phone = edit(two, "A", { description: "先買土" }, "09:30", "phone");
    const linked = edit(two, "A", { folder: BALCONY }, "10:00");
    expect(taskIn(mergeTasks(linked, phone), "A").description).toBe("先買土");
  });

  test("changed here since it was read, stays", () => {
    const changed = edit(written, "A", { description: "先量長寬高" }, "09:30");
    expect(taskIn(link(changed), "A")).toMatchObject({
      folder: BALCONY,
      description: "先量長寬高",
    });
    expect(taskIn(link(changed), "A").changes.at(-1)).not.toHaveProperty("movedDescription");
  });

  test("written again after it, the same words too, is a description as any other, until it is cleared", () => {
    const again = edit(link(written), "A", { description: "先量長寬" }, "11:00", "again");
    expect(taskIn(again, "A").description).toBe("先量長寬");
    expect(descriptionChangeOf(taskIn(again, "A"))?.id).toBe("again");
    expect(taskIn(link(again, "12:00", "again"), "A").description).toBe("");
    expect(taskIn(edit(again, "A", { description: "" }, "12:00"), "A").description).toBe("");
  });

  test("does not come back when the folder is let go of, linked again, or the task deleted and restored", () => {
    const after = [
      { folder: null },
      { folder: BALCONY },
      { deleted: true },
      { deleted: false },
    ].reduce((file, set, index) => edit(file, "A", set, `11:0${index}`), link(written));
    expect(taskIn(after, "A")).toMatchObject({ folder: BALCONY, description: "", deleted: false });
  });
});

describe("the task of a folder", () => {
  test("is the one linked to it; a deleted one, or one let go of, is not", () => {
    const linked = edit(two, "A", { folder: BALCONY }, "10:00");
    expect(linkedTo(linked)).toEqual(["A"]);
    expect(linkedTo(linked, pathOf("專案"))).toEqual([]);
    expect(linkedTo(edit(linked, "A", { status: "done" }, "10:01"))).toEqual(["A"]);
    expect(linkedTo(edit(linked, "A", { deleted: true }, "10:01"))).toEqual([]);
    expect(linkedTo(edit(linked, "A", { folder: null }, "10:01"))).toEqual([]);
  });

  test("of two linked to it apart, on every device the one linked first; the other after it", () => {
    const here = edit(two, "A", { folder: BALCONY }, "10:05", "x");
    const there = edit(two, "B", { folder: BALCONY }, "10:00", "y");
    for (const file of [mergeTasks(here, there), mergeTasks(there, here)]) {
      expect(linkedTo(file)).toEqual(["B", "A"]);
      // Once the first lets go, it is the other's.
      expect(linkedTo(edit(file, "B", { folder: null }, "11:00"))).toEqual(["A"]);
      // Linked again, it comes last.
      const again = edit(
        edit(file, "B", { folder: null }, "11:00"),
        "B",
        { folder: BALCONY },
        "11:01",
      );
      expect(linkedTo(again)).toEqual(["A", "B"]);
    }
  });

  test("two linked at one moment by changes of one ID are told apart by their own", () => {
    const linked = ["B", "A"].map(
      (id) =>
        taskOf(
          id,
          [
            {
              id: "c",
              at: at("10:00").toISOString(),
              set: { title: id, folder: BALCONY },
              unknown: {},
              unknownInSet: {},
            },
          ],
          {},
        ) ?? panic("no title"),
    );
    expect(linkedTo({ tasks: linked, unknown: {} })).toEqual(["A", "B"]);
  });

  test("is found however the path is composed", () => {
    const linked = edit(two, "A", { folder: pathOf("Cafe\u0301") }, "10:00");
    expect(linkedTo(linked, pathOf("Caf\u00e9"))).toEqual(["A"]);
  });
});

describe("the main note (主筆記)", () => {
  test.each([
    ["README.md", true],
    ["readme.md", true],
    ["Readme.md", true],
    ["README", false],
    ["README.txt", false],
    ["README 2.md", false],
    ["我的README.md", false],
  ])("%s: %s", (name, is) => {
    expect(isMainNoteName(name)).toBe(is);
  });

  test("is right in its folder, as it is written there; README.md before another of them", () => {
    const notes = mainNotesIn(
      ["a/readme.md", "a/b/x.md", "a/c/README.md", "a/c/Readme.md", "a/d/e/README.md"].map(pathOf),
    );
    expect(["a", "a/b", "a/c", "a/d", "a/d/e"].map((folder) => notes.of(pathOf(folder)))).toEqual([
      "a/readme.md",
      undefined,
      "a/c/README.md",
      undefined,
      "a/d/e/README.md",
    ]);
  });

  test("is the first linked task's; another README, or note, is nobody's", () => {
    const file = edit(two, "A", { folder: BALCONY }, "10:00");
    const files = ["專案/陽台種菜/README.md", "專案/陽台種菜/readme.md"].map(pathOf);
    const notes = mainNotesIn(files);
    const idOf = (path: string) => taskOfMainNote(file, pathOf(path), notes)?.id;
    expect(idOf("專案/陽台種菜/README.md")).toBe("A");
    expect(idOf("專案/陽台種菜/readme.md")).toBeUndefined();
    expect(idOf("專案/陽台種菜/日照紀錄.md")).toBeUndefined();
    expect(idOf("專案/README.md")).toBeUndefined();
    expect(idOf("README.md")).toBeUndefined();
    // Not listed yet: just made.
    expect(taskOfMainNote(file, pathOf("專案/陽台種菜/readme.md"), mainNotesIn([]))?.id).toBe("A");
  });
});

describe("the description in the main note", () => {
  test.each([
    ["an empty note", "", "先量長寬\n"],
    ["one of blank lines", "\n\n", "先量長寬\n"],
    ["after a line with its end", "## 目標\n", "## 目標\n\n先量長寬\n"],
    ["after one with none", "## 目標", "## 目標\n\n先量長寬\n"],
    ["after a blank line", "## 目標\n\n", "## 目標\n\n先量長寬\n"],
    ["after several", "## 目標\n\n\n", "## 目標\n\n\n先量長寬\n"],
    ["with the note's own line ends", "a\r\n", "a\r\n\r\n先量長寬\r\n"],
  ])("%s", (_, note, after) => {
    expect(withDescription(note, "先量長寬")).toBe(after);
    // What is there already is not put in again.
    expect(withDescription(after, "先量長寬")).toBe(after);
    expect(descriptionWithin(after, "先量長寬")).toBe(true);
  });

  test("of several lines, and none", () => {
    expect(withDescription("a\r\n", "一\n二\n")).toBe("a\r\n\r\n一\r\n二\r\n");
    expect(withDescription("a", "")).toBe("a");
  });

  test("is not taken to be there when the note only ends as it does", () => {
    expect(descriptionWithin("記得先量長寬\n", "先量長寬")).toBe(false);
    expect(withDescription("記得先量長寬\n", "先量長寬")).toBe("記得先量長寬\n\n先量長寬\n");
  });
});

describe("a description taken off the end of a main note again", () => {
  test.each([
    ["內文\n\n先量長寬\n", "內文\n\n"],
    ["先量長寬\n", ""],
    ["內文\r\n\r\n先量長寬\r\n\r\n", "內文\r\n\r\n"],
    ["內文，先量長寬\n", "內文，先量長寬\n"],
    ["先量長寬\n\n後來寫的\n", "先量長寬\n\n後來寫的\n"],
  ])("%j is %j", (note, left) => {
    expect(withoutDescription(note, "先量長寬")).toBe(left);
  });

  test("of more than one line, in the note's line ends; a blank one takes nothing", () => {
    expect(withoutDescription("內文\r\n\r\n一\r\n二\r\n", "一\n二\n")).toBe("內文\r\n\r\n");
    expect(withoutDescription("內文\n", " ")).toBe("內文\n");
  });
});

describe("the name of a new folder", () => {
  test.each([
    ["陽台種菜", "陽台種菜"],
    ["買菜/煮飯: 週末?", "買菜煮飯 週末"],
    ["..\\祕密", "祕密"],
    ["句點結尾. ", "句點結尾"],
    ["???", "未命名"],
    ["a\u0000b\tc", "ab c"],
  ])("%j: %j", (title, name) => {
    expect(folderNameFor(title, [], "未命名")).toBe(name);
  });

  test("without what would end or cut a link to a note in it", () => {
    expect(folderNameFor("修好 #123 [急] a^b", [], "未命名")).toBe("修好 123 急 ab");
  });

  test("taken, in any case or width, it gets the first number that is not", () => {
    expect(folderNameFor("Garden", ["garden", "GARDEN 2", "Ｇarden 3"], "未命名")).toBe("Garden 4");
  });

  test("a very long one is cut where every file system takes it, with its number", () => {
    expect(folderNameFor("🌱".repeat(200), ["🌱".repeat(60)], "未命名")).toBe(
      `${"🌱".repeat(60)} 2`,
    );
  });
});

test("the other files of the folder, at every depth, the last modified first", () => {
  const file = (path: string, modifiedAt?: number) => ({
    path: pathOf(path),
    ...(modifiedAt === undefined ? {} : { modifiedAt }),
  });
  const files = [
    file("專案/陽台種菜/README.md", 9),
    file("專案/陽台種菜/舊.md"),
    file("專案/陽台種菜/日照紀錄.md", 1),
    file("專案/陽台種菜/圖/陽台.jpg", 3),
    file("專案/陽台種菜/圖/README.md", 2),
    file("專案/陽台種菜 2/別的.md", 8),
    file("專案/.git/x", 9),
  ];
  expect(otherFilesIn(pathOf("專案/陽台種菜/README.md"), files).map(({ path }) => path)).toEqual([
    "專案/陽台種菜/圖/陽台.jpg",
    "專案/陽台種菜/圖/README.md",
    "專案/陽台種菜/日照紀錄.md",
    "專案/陽台種菜/舊.md",
  ]);
});

describe("the titles main notes are listed by", () => {
  const OTHER = pathOf("專案/搬家");
  const notes = mainNotesIn(
    ["專案/陽台種菜/README.md", "專案/陽台種菜/資料/README.md", "別處/README.md"].map(pathOf),
  );
  const titles = (file: TasksFile) => [...mainNoteTitlesIn(linkedTasksIn(file), notes)];

  test("are their tasks', and only of the folder's own README", () => {
    expect(titles(two)).toEqual([]);
    const linked = edit(two, "A", { folder: BALCONY }, "10:00");
    expect(titles(linked)).toEqual([["專案/陽台種菜/README.md", "A"]]);
    expect(titles(edit(linked, "A", { title: "種菜" }, "10:01"))).toEqual([
      ["專案/陽台種菜/README.md", "種菜"],
    ]);
    expect(titles(edit(linked, "A", { title: "種菜 #居家" }, "10:01"))).toEqual([
      ["專案/陽台種菜/README.md", "種菜"],
    ]);
  });

  test("are the first task's where two are linked, and none's where there is no README", () => {
    const first = edit(two, "B", { folder: BALCONY }, "10:00");
    expect(titles(edit(first, "A", { folder: BALCONY }, "10:01"))).toEqual([
      ["專案/陽台種菜/README.md", "B"],
    ]);
    expect(titles(edit(two, "A", { folder: OTHER }, "10:00"))).toEqual([]);
  });
});
