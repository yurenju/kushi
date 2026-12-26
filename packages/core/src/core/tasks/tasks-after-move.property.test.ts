import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { notePath } from "../vault/vault-contract.ts";
import { redescribed, tasksAfterMove } from "./tasks-after-move.ts";
import { linkedTasksIn } from "./linked-folder.ts";
import { mergeTasks } from "./merge.ts";
import { addTask, changeTask, emptyTasksFile, type TasksFile } from "./task.ts";
import { writeTasksFile } from "./tasks-file.ts";
import { anyTasksFile, read } from "./tasks-file-testing.ts";

const NOW = new Date("2026-12-23T09:00:00.000Z");
const moves = (...pairs: readonly (readonly [string, string])[]) =>
  new Map(pairs.map(([from, to]) => [notePath(from), notePath(to)]));
const stamp = () => {
  let made = 0;
  return { at: NOW, newId: () => `move-${(made += 1)}` };
};
/** A file with a task linked to each folder, called as it is, made one after another. */
const linkedTo = (...folders: readonly string[]): TasksFile =>
  folders.reduce((file, folder, index) => {
    const id = `t-${index}`;
    const at = new Date(Date.UTC(2026, 11, 1, 0, index));
    const added = addTask(file, { id, title: id, day: null }, { at, changeId: `${id}-0` });
    return changeTask(added, id, { folder: notePath(folder) }, { at, changeId: `${id}-1` });
  }, emptyTasksFile);
const foldersOf = (file: TasksFile) => file.tasks.map(({ folder }) => folder);

describe("a folder moved", () => {
  test.each([
    ["itself", ["專案/菜", "封存/菜"], ["封存/菜", "封存/菜/苗", "專案2/菜", "專案"]],
    [
      "the one above",
      ["專案", "封存/專案"],
      ["封存/專案/菜", "封存/專案/菜/苗", "專案2/菜", "封存/專案"],
    ],
    [
      "into one whose name begins the same",
      ["專案", "專案2/專案"],
      ["專案2/專案/菜", "專案2/專案/菜/苗", "專案2/菜", "專案2/專案"],
    ],
    ["one whose name it begins", ["專案2", "舊"], ["專案/菜", "專案/菜/苗", "舊/菜", "專案"]],
    ["one inside", ["專案/菜/苗", "苗"], ["專案/菜", "苗", "專案2/菜", "專案"]],
  ] as const)("%s", (_, move, now) => {
    const file = linkedTo("專案/菜", "專案/菜/苗", "專案2/菜", "專案");
    expect(foldersOf(tasksAfterMove(file, moves(move), stamp()))).toEqual(now);
  });

  test("renamed in case alone, or written in another Unicode form", () => {
    const file = linkedTo("Garden/a", "Cafe\u0301");
    const moved = tasksAfterMove(file, moves(["Garden", "garden"], ["Caf\u00e9", "店"]), stamp());
    expect(foldersOf(moved)).toEqual(["garden/a", "店"]);
  });

  test("is one change, by who moved it, that sets nothing else", () => {
    const moved = tasksAfterMove(linkedTo("專案"), moves(["專案", "舊"]), {
      at: NOW,
      newId: () => "move",
      by: "Claude",
    });
    expect(moved.tasks[0]?.changes.slice(2)).toEqual([
      {
        id: "move",
        at: NOW.toISOString(),
        by: "Claude",
        set: { folder: "舊" },
        unknown: {},
        unknownInSet: {},
      },
    ]);
  });

  test("a deleted task follows, still deleted", () => {
    const file = changeTask(linkedTo("專案"), "t-0", { deleted: true }, { at: NOW, changeId: "x" });
    expect(tasksAfterMove(file, moves(["專案", "舊"]), stamp()).tasks[0]).toMatchObject({
      folder: "舊",
      deleted: true,
    });
  });

  test("of two tasks linked to it the first stays the first, even when its clock was far ahead", () => {
    const later = { at: new Date("2027-06-01T00:00:00.000Z"), changeId: "ahead" };
    const file = changeTask(linkedTo("專案", "專案"), "t-0", { title: "先連的" }, later);
    let made = 9;
    const moved = tasksAfterMove(file, moves(["專案", "舊"]), {
      at: NOW,
      newId: () => `move-${(made -= 1)}`,
    });
    const linked = linkedTasksIn(moved).linkedTo(notePath("舊"));
    expect(linked.map(({ id }) => id)).toEqual(["t-0", "t-1"]);
  });
});

describe("a folder moved to where another task's folder was, gone from there in another program", () => {
  test("is not that one's: it is linked to none, in one change, and the one that follows has it", () => {
    const file = linkedTo("菜", "菜 2", "菜/苗");
    const moved = tasksAfterMove(file, moves(["菜 2", "菜"]), stamp());
    expect(foldersOf(moved)).toEqual([null, "菜", "菜/苗"]);
    expect(moved.tasks[0]?.changes.slice(2)).toMatchObject([{ set: { folder: null } }]);
    expect(
      linkedTasksIn(moved)
        .linkedTo(notePath("菜"))
        .map(({ id }) => id),
    ).toEqual(["t-1"]);
  });

  test("a deleted one's too, for when it is restored", () => {
    const file = changeTask(
      linkedTo("菜", "菜 2"),
      "t-0",
      { deleted: true },
      { at: NOW, changeId: "x" },
    );
    expect(foldersOf(tasksAfterMove(file, moves(["菜 2", "菜"]), stamp()))).toEqual([null, "菜"]);
  });

  test("it stays linked when no link moves there, and when its own moves on in the same move", () => {
    const alone = linkedTo("菜", "別的");
    expect(tasksAfterMove(alone, moves(["菜 2", "菜"]), stamp())).toBe(alone);
    const both = tasksAfterMove(
      linkedTo("菜", "菜 2"),
      moves(["菜", "舊"], ["菜 2", "菜"]),
      stamp(),
    );
    expect(foldersOf(both)).toEqual(["舊", "菜"]);
  });

  test("one that followed the same move a moment before stays", () => {
    const file = linkedTo("菜", "菜 2");
    expect(
      foldersOf(
        tasksAfterMove(file, moves(["菜 2", "菜"]), stamp(), { followed: new Set(["t-0"]) }),
      ),
    ).toEqual(["菜", "菜"]);
  });
});

describe("descriptions a move changes", () => {
  const relinked = (description: string) => description.replaceAll("[[想法]]", "[[靈感]]");
  const at = new Date(Date.UTC(2026, 11, 2));
  /** Tasks with these descriptions, the first linked to 專案. */
  const described = (...descriptions: readonly string[]) =>
    descriptions.reduce(
      (file, description, index) =>
        addTask(
          file,
          { id: `d-${index}`, title: "買菜", day: null, description },
          { at, changeId: `d-${index}` },
        ),
      linkedTo("專案"),
    );

  test("are one change of each, one done or deleted too, and no other task is written", () => {
    let file = described("看 [[想法]]", "看 [[別的]]", "", "[[想法]]", "[[想法]]!");
    file = changeTask(file, "d-3", { status: "done" }, { at, changeId: "done" });
    file = changeTask(file, "d-4", { deleted: true }, { at, changeId: "gone" });
    const after = tasksAfterMove(file, moves(), stamp(), { relinked });
    expect(after.tasks.map(({ description }) => description)).toEqual([
      "",
      "看 [[靈感]]",
      "看 [[別的]]",
      "",
      "[[靈感]]",
      "[[靈感]]!",
    ]);
    expect(after.tasks[4]?.status).toBe("done");
    expect(after.tasks[5]?.deleted).toBe(true);
    expect(after.tasks[1]?.changes.at(-1)?.set).toEqual({ description: "看 [[靈感]]" });
    const changesMade = after.tasks.map(
      ({ changes }, index) => changes.length - (file.tasks[index]?.changes.length ?? 0),
    );
    expect(changesMade).toEqual([0, 1, 0, 0, 1, 1]);
    const kept = after.tasks.filter((task, index) => task === file.tasks[index]);
    expect(kept.map(({ id }) => id)).toEqual([0, 2, 3].map((index) => file.tasks[index]?.id));
    expect(redescribed(file, after)).toEqual(["d-0", "d-3", "d-4"]);
  });

  test("are in the same change as the folder of the task, when that moves too", () => {
    const edit = { description: "[[想法]]" };
    const file = changeTask(linkedTo("專案"), "t-0", edit, { at, changeId: "typed" });
    const after = tasksAfterMove(file, moves(["專案", "舊"]), stamp(), { relinked });
    expect(after.tasks[0]?.changes.slice(3)).toMatchObject([
      { set: { folder: "舊", description: "[[靈感]]" } },
    ]);
  });

  test("with none, it is the same file; a task that followed a moment before is left alone", () => {
    const file = described("看 [[別的]]", "[[想法]]");
    expect(tasksAfterMove(described(), moves(), stamp(), { relinked }).tasks).toHaveLength(1);
    const followed = new Set(["d-1"]);
    expect(tasksAfterMove(file, moves(), stamp(), { relinked, followed })).toBe(file);
  });
});

const anyFile = anyTasksFile.map((file) => read(JSON.stringify(file)));
const anyMove = fc.constantFrom(
  moves(["專案", "封存/專案"]),
  moves(["專案", "專案2"]),
  moves(["專案/陽台種菜", "陽台"]),
  moves(["專案2", "別的"]),
);

test("every link inside follows once, and nothing else of any task changes", () => {
  fc.assert(
    fc.property(anyFile, anyMove, (file, moved) => {
      const [[from, to] = []] = moved;
      const after = tasksAfterMove(file, moved, stamp());
      const inside = (folder: string | null) =>
        folder !== null && (folder === from || folder.startsWith(`${from}/`));
      expect(after.tasks).toHaveLength(file.tasks.length);
      after.tasks.forEach((task, index) => {
        const before = file.tasks[index];
        const folder = before?.folder ?? null;
        const follows = inside(folder);
        expect(task.changes.length - (before?.changes.length ?? 0)).toBe(follows ? 1 : 0);
        expect({ ...task, changes: [] }).toEqual({
          ...before,
          folder: follows ? folder?.replace(String(from), String(to)) : folder,
          changes: [],
        });
      });
      expect(after === file).toBe(!file.tasks.some(({ folder }) => inside(folder)));
    }),
  );
});

test("a folder has the same tasks in the same order as before it moved", () => {
  fc.assert(
    fc.property(anyFile, (file) => {
      const ids = (of: TasksFile, folder: string) =>
        linkedTasksIn(of)
          .linkedTo(notePath(folder))
          .map(({ id }) => id);
      const after = tasksAfterMove(file, moves(["專案", "新"]), stamp());
      expect(ids(after, "新")).toEqual(ids(file, "專案"));
      expect(ids(after, "新/陽台種菜")).toEqual(ids(file, "專案/陽台種菜"));
    }),
  );
});

test("merged with what another device changed meanwhile, both are there, in either order", () => {
  fc.assert(
    fc.property(anyFile, fc.string({ minLength: 1 }), (file, title) => {
      const moved = tasksAfterMove(file, moves(["專案", "新"]), stamp());
      const edited = file.tasks.reduce(
        (last, { id }) =>
          changeTask(last, id, { title: `${title}!` }, { at: NOW, changeId: `edit-${id}` }),
        file,
      );
      const merged = mergeTasks(moved, edited);
      expect(writeTasksFile(mergeTasks(edited, moved))).toBe(writeTasksFile(merged));
      const byId = new Map(moved.tasks.map((task) => [task.id, task]));
      for (const task of merged.tasks) {
        expect(task.folder).toBe(byId.get(task.id)?.folder);
        expect(task.title).toBe(`${title}!`);
      }
    }),
  );
});
