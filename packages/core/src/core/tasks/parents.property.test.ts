import * as fc from "fast-check";
import { expect, test } from "vitest";
import { mergeTasks } from "./merge.ts";
import { addTask, changeTask, emptyTasksFile, type TasksFile } from "./task.ts";
import { writeTasksFile } from "./tasks-file.ts";
import { read } from "./tasks-file-testing.ts";

const IDS = ["A", "B", "C", "D", "E"];
const anyId = fc.constantFrom(...IDS);

/** A move a device makes, by a clock of its own that may stand still or go back. */
const move = fc.record({
  task: anyId,
  parent: fc.option(fc.oneof(anyId, fc.constant("gone")), { nil: null }),
  minute: fc.nat({ max: 5 }),
});
type Move = { readonly task: string; readonly parent: string | null; readonly minute: number };

const start = IDS.reduce(
  (file, id) =>
    addTask(file, { id, title: id, day: null }, { at: new Date(0), changeId: `made-${id}` }),
  emptyTasksFile,
);

const parentsOf = (file: TasksFile) => new Map(file.tasks.map(({ id, parent }) => [id, parent]));

/** Whether going from parent to parent up from `id` comes back to a task already met. */
const goesRound = (parents: ReadonlyMap<string, string | null>, id: string): boolean => {
  const met = new Set<string>();
  for (let at: string | null = id; at !== null; at = parents.get(at) ?? null) {
    if (met.has(at)) return true;
    met.add(at);
  }
  return false;
};

/** The file of the device `name`, which made `moves` one after another. */
const madeBy = (name: string, moves: readonly Move[]): TasksFile =>
  moves.reduce(
    (file, { task, parent, minute }, index) =>
      changeTask(
        file,
        task,
        { parent },
        { at: new Date(60_000 * minute), changeId: `${name}-${index}` },
      ),
    start,
  );

test("devices that moved tasks apart come to the same parents in any order, with no cycle and no task lost", () => {
  const moves = fc.array(move, { maxLength: 8 });
  fc.assert(
    fc.property(moves, moves, moves, (one, two, three) => {
      const [a, b, c] = [madeBy("a", one), madeBy("b", two), madeBy("c", three)];
      const all = mergeTasks(mergeTasks(a, b), c);
      const text = writeTasksFile(all);
      expect(writeTasksFile(mergeTasks(c, mergeTasks(b, a)))).toBe(text);
      expect(writeTasksFile(mergeTasks(mergeTasks(b, c), mergeTasks(a, b)))).toBe(text);
      expect(all.tasks.map(({ id }) => id).toSorted()).toEqual(IDS);
      const parents = parentsOf(all);
      expect(IDS.filter((id) => goesRound(parents, id))).toEqual([]);
      expect(parentsOf(read(text))).toEqual(parents);
      // Each is under one it was once put under, or under none.
      const never = all.tasks.filter(
        ({ parent, changes }) =>
          parent !== null && !changes.some(({ set }) => set.parent === parent),
      );
      expect(never).toEqual([]);
    }),
  );
});

test("a move that makes no cycle here is made, whatever the clock says", () => {
  fc.assert(
    fc.property(
      fc.array(move, { maxLength: 8 }),
      fc.array(move, { maxLength: 8 }),
      move,
      (one, two, last) => {
        const file = mergeTasks(madeBy("a", one), madeBy("b", two));
        const wanted = new Map(parentsOf(file)).set(last.task, last.parent);
        const moved = changeTask(
          file,
          last.task,
          { parent: last.parent },
          { at: new Date(60_000 * last.minute), changeId: "last" },
        );
        // Read again, the parents are worked out from all of the changes.
        expect(parentsOf(read(writeTasksFile(moved)))).toEqual(
          goesRound(wanted, last.task) ? parentsOf(file) : wanted,
        );
      },
    ),
  );
});
