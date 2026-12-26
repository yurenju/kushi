import { useLayoutEffect, useRef, useState } from "react";
import { focusAndShow, hasFocusOnScreen } from "../shell/page-focus.ts";
import { besideRow, focusOnTasks, rowIdOf, taskCheckId, type TaskPlace } from "./task-focus.ts";
import type { SetStatus } from "./task-row.tsx";
import { askingBelow, type StatusQuestion } from "./status-question.tsx";
import type { TasksShown, TaskStore } from "./task-store.ts";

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
 * Finishing and reopening tasks where they are listed. A task finished here stays
 * where it is until the page is left, so that a wrong click is easily taken
 * back: `inPlace` has the IDs of those (see `groupTasks`). It is the page's
 * own, kept nowhere, so reading the file again changes nothing of it. It does
 * not matter how it was finished here: its line in the note's text does too.
 * `ask` asks what becomes of those below it that are still to do.
 */
export const useTaskStatus = (
  store: TaskStore,
  tasks: TasksShown,
  ask: (question: StatusQuestion) => void,
  place: TaskPlace,
): { readonly inPlace: ReadonlySet<string>; readonly setStatus: SetStatus } => {
  const [inPlace, setInPlace] = useState<ReadonlySet<string>>(new Set());
  const [seen, setSeen] = useState(tasks);
  if (seen !== tasks) {
    // As it is drawn, for a row not to be put away and come back.
    setSeen(tasks);
    const finished = finishedHere(seen, tasks);
    if (finished.length > 0) setInPlace((ids) => new Set([...ids, ...finished]));
  }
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

  const setStatus: SetStatus = (task, status, within) =>
    askingBelow({ store, ask }, task, status, (below) => {
      const rowId = rowIdOf(place, task.id, within);
      const byKey = document.activeElement?.matches(":focus-visible") ?? false;
      const beside = besideRow(rowId);
      if (!store.changeAll([{ id: task.id, edit: { status } }, ...below])) return;
      changed.current = { rowId, byKey, beside };
    });

  return { inPlace, setStatus };
};
