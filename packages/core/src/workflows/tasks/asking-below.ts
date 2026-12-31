import { openBelow, type TaskStatus, taskName } from "../../core/tasks/index.ts";
import type { EditOf, SavedTasks } from "./saved-tasks.ts";

/** What a task is once it is no longer to do. */
export type Finished = Exclude<TaskStatus, "open">;

/** What is asked before a task with others below it still to do is done or cancelled. */
export type StatusQuestion = {
  readonly title: string;
  readonly status: Finished;
  /** How many below it, on any level, are still to do. */
  readonly open: number;
  /** An answer was chosen: what those are to be too, undefined for nothing. Not called when it is only closed. */
  readonly onAnswer: (below: Finished | undefined) => void;
};

/**
 * The one way the person gives a task another status, wherever they do it:
 * `give` is called with the edits of the tasks below it that go with that,
 * at once when there is nothing to ask, or else once the question put to
 * `ask` is answered. It is not called when that is only closed: nothing is
 * to change then. Those done or cancelled already are left as they are, and
 * so are those of `settled`, which the same action gives a status itself.
 */
export const askingBelow = (
  { store, ask }: { readonly store: SavedTasks; readonly ask: (question: StatusQuestion) => void },
  { id, title }: { readonly id: string; readonly title: string },
  status: TaskStatus,
  give: (below: readonly EditOf[]) => void,
  settled: ReadonlySet<string> = new Set(),
): void => {
  const open = () =>
    openBelow(store.getSnapshot().file, id).filter((task) => !settled.has(task.id));
  const asked = status === "open" ? [] : open().map((task) => task.id);
  if (status === "open" || asked.length === 0) {
    give([]);
    return;
  }
  ask({
    title: taskName({ title }),
    status,
    open: asked.length,
    onAnswer: (below) =>
      give(
        below === undefined
          ? []
          : open()
              // Not one that came from another device since: it was not in the number.
              .filter((task) => asked.includes(task.id))
              .map((task) => ({ id: task.id, edit: { status: below } })),
      ),
  });
};
