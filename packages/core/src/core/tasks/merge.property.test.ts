import * as fc from "fast-check";
import { expect, test } from "vitest";
import { mergeTasks } from "./merge.ts";
import { panic } from "../../lib/result/index.ts";
import { changeTask, descriptionChangeOf, type TasksFile } from "./task.ts";
import { writeTasksFile } from "./tasks-file.ts";
import { anyTasksFile, asList, asRecord, comparable, read } from "./tasks-file-testing.ts";

const readAny = (file: unknown): TasksFile => read(JSON.stringify(file));

/**
 * Files that share the IDs of tasks and changes but agree on nothing else:
 * worse than any two devices make, as an ID stands for one change.
 */
const files = fc.tuple(
  anyTasksFile.map(readAny),
  anyTasksFile.map(readAny),
  anyTasksFile.map(readAny),
);

test("neither the order nor the grouping of merges, nor merging again, changes the result", () => {
  fc.assert(
    fc.property(files, ([a, b, c]) => {
      const merged = writeTasksFile(mergeTasks(a, mergeTasks(b, c)));
      expect(writeTasksFile(mergeTasks(mergeTasks(a, b), c))).toBe(merged);
      expect(writeTasksFile(mergeTasks(mergeTasks(c, a), b))).toBe(merged);
      expect(writeTasksFile(mergeTasks(mergeTasks(b, read(merged)), a))).toBe(merged);
      expect(writeTasksFile(mergeTasks(read(merged), read(merged)))).toBe(merged);
    }),
  );
});

/** The names of the fields at each level of `file`, by where they are. */
const fieldsOf = (file: TasksFile): readonly string[] => {
  const { tasks, ...rest } = asRecord(JSON.parse(writeTasksFile(file)));
  const at = (where: string, value: unknown) =>
    Object.keys(asRecord(value)).map((name) => `${where} ${JSON.stringify(name)}`);
  return [
    ...at("file", rest),
    ...asList(tasks).flatMap((task) => {
      const { id, changes } = asRecord(task);
      return [
        // Said only of a deleted task, or one with tags, a day it was finished on, a description, a parent or a folder, which another change may undo.
        ...at(String(id), task).filter(
          (field) => !/ "(deleted|tags|description|finishedOn|parent|folder)"$/.test(field),
        ),
        ...asList(changes).flatMap((change) => {
          const { id: changeId, set } = asRecord(change);
          const where = `${String(id)} ${String(changeId)}`;
          return [...at(where, change), ...at(`${where} set`, { ...asRecord(set) })];
        }),
      ];
    }),
  ];
};

test("every task, change and field the format does not know, of either file, is in the result", () => {
  // The same change is the same on every device, so its known fields are, too.
  const known = / set "(title|description|status|day|finishedOn|parent|folder|deleted)"$/;
  fc.assert(
    fc.property(files, ([a, b]) => {
      const merged = new Set(fieldsOf(mergeTasks(a, b)));
      const lost = [...fieldsOf(a), ...fieldsOf(b)].filter(
        (field) => !known.test(field) && !merged.has(field),
      );
      expect(lost).toEqual([]);
    }),
  );
});

test("devices that each have some of the changes have them all, as they were made, once merged", () => {
  const shared = anyTasksFile.chain((file) => {
    const count = file.tasks.reduce((sum, { changes }) => sum + changes.length, 0);
    const holders = fc.array(fc.constantFrom("a", "b", "both"), {
      minLength: count,
      maxLength: count,
    });
    return holders.map((heldBy) => ({ file, heldBy }));
  });
  fc.assert(
    fc.property(shared, ({ file, heldBy }) => {
      const partOf = (device: string): TasksFile => {
        let index = -1;
        const tasks = file.tasks.map((task) => ({
          ...task,
          changes: task.changes.filter(() => {
            index += 1;
            return heldBy[index] === device || heldBy[index] === "both";
          }),
        }));
        return readAny({ ...file, tasks: tasks.filter(({ changes }) => changes.length > 0) });
      };
      const merged = writeTasksFile(mergeTasks(partOf("a"), partOf("b")));
      const whole = JSON.stringify(file);
      const byId = (text: string) => {
        const { tasks, ...rest } = asRecord(comparable(text));
        return {
          ...rest,
          tasks: new Map(asList(tasks).map((task) => [asRecord(task)["id"], task])),
        };
      };
      expect(byId(merged)).toEqual(byId(whole));
      // And the values beside the changes are what the changes come to.
      const values = (tasks: TasksFile["tasks"]) =>
        new Map(
          tasks.map(
            ({ id, title, description, status, day, finishedOn, parent, folder, deleted }) => [
              id,
              { title, description, status, day, finishedOn, parent, folder, deleted },
            ],
          ),
        );
      expect(values(read(merged).tasks)).toEqual(values(read(whole).tasks));
    }),
  );
});

/** What a device does at some time: writes a description, moves the one it knows to the main note, or hears from another. */
const deeds = fc.array(
  fc.record({
    device: fc.nat({ max: 2 }),
    does: fc.constantFrom("write", "write", "clear", "move", "hear"),
    from: fc.nat({ max: 2 }),
    minute: fc.nat({ max: 59 }),
  }),
  { maxLength: 14 },
);

test("whatever devices know and their clocks say, a description is there unless that very one was moved, on all of them", () => {
  const start = readAny({
    version: 1,
    tasks: [{ id: "t", changes: [{ id: "c", at: "2026-12-23T08:00:00Z", set: { title: "甲" } }] }],
  });
  const taskIn = (file: TasksFile) => file.tasks[0] ?? panic("no task");
  fc.assert(
    fc.property(deeds, (done) => {
      const devices = [start, start, start];
      const at = (device: number) => devices[device] ?? panic("no device");
      /** The IDs of the changes whose descriptions were moved. */
      const moved = new Set<string>();
      /** Each description written, or cleared, with the change it became. */
      const written: { readonly at: string; readonly id: string; readonly description: string }[] =
        [];
      for (const [index, { device, does, from, minute }] of done.entries()) {
        const stamp = { at: new Date(2026, 11, 23, 9, minute), changeId: `c-${index}` };
        const file = at(device);
        const known = descriptionChangeOf(taskIn(file))?.id;
        if (does === "hear") devices[device] = mergeTasks(file, at(from));
        else if (does === "move") {
          if (known === undefined) continue;
          devices[device] = changeTask(file, "t", {}, stamp, known);
          moved.add(known);
        } else {
          const description = does === "clear" ? "" : `第 ${index} 段`;
          const changed = changeTask(file, "t", { description }, stamp);
          devices[device] = changed;
          // Clearing what is blank already is no change.
          if (changed === file) continue;
          const { at: when } = taskIn(changed).changes.at(-1) ?? panic("no change");
          written.push({ at: when, id: stamp.changeId, description });
        }
      }
      const [a, b, c] = [at(0), at(1), at(2)];
      const all = taskIn(mergeTasks(a, mergeTasks(b, c)));
      expect(taskIn(mergeTasks(mergeTasks(c, a), b))).toEqual(all);
      const last = written
        .toSorted((one, other) => (`${one.at} ${one.id}` < `${other.at} ${other.id}` ? -1 : 1))
        .at(-1);
      expect(all.description).toBe(
        last === undefined || moved.has(last.id) ? "" : last.description,
      );
    }),
  );
});
