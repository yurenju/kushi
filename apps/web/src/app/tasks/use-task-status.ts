import { useLayoutEffect, useRef, useState } from "react";
import { askingBelow, type StatusQuestion } from "@kushi/core/workflows/tasks/asking-below.ts";
import type { TasksShown } from "@kushi/core/workflows/tasks/saved-tasks.ts";
import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";
import { besideRow, focusOnTasks, rowIdOf, taskCheckId, type TaskPlace } from "./task-focus.ts";
import type { SetStatus } from "./task-row.tsx";
import type { TaskStore } from "./task-store.ts";

/**
 * The IDs of the tasks finished on this device between `before` and `now`.
 * Not one that was finished already: in 已完成 it stays there.
 */
const finishedHere = (before: TasksShown, now: TasksShown): readonly string[] => {
  const finished = [...now.changedHere.values()].filter(
    (task) => task.status !== "open" && before.changedHere.get(task.id) !== task,
  );
  if (finished.length === 0) return [];
  const open = new Set(
    before.file.tasks.flatMap(({ id, status }) => (status === "open" ? id : [])),
  );
  return finished.flatMap(({ id }) => (open.has(id) ? id : []));
};

/**
 * The IDs of the tasks finished on this device since the page was opened
 * (see `groupTasks`): one stays where it is until the page is left, so that a
 * wrong click is easily taken back. It is the page's own, kept nowhere, so
 * reading the file again changes nothing of it. It does not matter how it was
 * finished here: its line in the note's text does too.
 */
export const useFinishedHere = (tasks: TasksShown): ReadonlySet<string> => {
  const [inPlace, setInPlace] = useState<ReadonlySet<string>>(new Set());
  const [last, setLast] = useState(tasks);
  if (last !== tasks) {
    // As it is drawn, for a row not to be put away and come back.
    setLast(tasks);
    const finished = finishedHere(last, tasks);
    if (finished.length > 0) setInPlace((ids) => new Set([...ids, ...finished]));
  }
  return inPlace;
};

/**
 * Finishing and reopening tasks where they are listed. `ask` asks what
 * becomes of those below one that are still to do.
 */
export const useTaskStatus = (
  store: TaskStore,
  ask: (question: StatusQuestion) => void,
  place: TaskPlace,
): SetStatus => {
  const changed = useRef<{
    readonly rowId: string;
    readonly byKey: boolean;
    readonly beside: readonly Element[];
  }>(undefined);

  // A task put back in its group from 已完成 has a new row there, and the
  // focus went with the old one: it goes to the new one's box.
  useLayoutEffect(() => {
    if (changed.current === undefined) return;
    const { rowId, byKey, beside } = changed.current;
    changed.current = undefined;
    const box = document.getElementById(taskCheckId(rowId));
    // Reopened in a daily note, it may be none of that day's.
    if (box === null) return focusOnTasks(beside);
    if (hasFocusOnScreen() && document.activeElement !== box) return;
    focusAndShow(box, byKey);
  });

  return (task, status, within) =>
    askingBelow({ store, ask }, task, status, (below) => {
      const rowId = rowIdOf(place, task.id, within);
      const byKey = document.activeElement?.matches(":focus-visible") ?? false;
      const beside = besideRow(rowId);
      if (!store.changeAll([{ id: task.id, edit: { status } }, ...below])) return;
      changed.current = { rowId, byKey, beside };
    });
};
