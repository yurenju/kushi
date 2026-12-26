import { type ReactNode, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { type ParentChoice, parentSearch, taskName } from "@kushi/core/core/tasks/index.ts";
import { type Notices, useNotices } from "../notice/notices.ts";
import { ChoiceDialog, MOST_LISTED } from "../shell/choice-dialog.tsx";
import { Marked } from "../shell/marked.tsx";
import { sayWithUndo } from "./say-with-undo.ts";
import { besideRow, focusOnTasks, taskCheckId } from "./task-focus.ts";
import { type TaskStore, useTasks, useTaskStore } from "./task-store.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** A task to be put under another, or under none. */
export type MovingTask = {
  readonly id: string;
  readonly title: string;
  /** The row it is moved from (`rowIdOf`), when it is moved in a list. */
  readonly rowId?: string;
};

/** Of all moves: only the last one can be undone, as an earlier one undone after it could close a cycle. */
const MOVED = "task-moved";

/** Puts `task` under what was chosen, with those below it, and says where it went, as its row may be gone. */
const moveTask = (
  store: TaskStore,
  notices: Notices,
  { rowId, ...task }: MovingTask,
  { parent, title: under }: ParentChoice,
): void => {
  const { id } = task;
  const title = taskName(task);
  const parentNow = () => store.getSnapshot().file.tasks.find((one) => one.id === id)?.parent;
  const before = parentNow();
  if (before === undefined || before === parent) return;
  const beside = rowId === undefined ? [] : besideRow(rowId);
  /** Its box, if its row is still there, or else the nearest one. */
  const focusAfter = () => {
    if (rowId === undefined) return;
    const box = document.getElementById(taskCheckId(rowId));
    focusOnTasks(box === null ? beside : [box]);
  };
  flushSync(() => store.change(id, { parent }));
  // Not when the tasks cannot be changed.
  if (parentNow() !== parent) return;
  focusAfter();
  sayWithUndo(notices, {
    key: MOVED,
    text:
      parent === null
        ? t(tasksMessages.movedOut, { title })
        : t(tasksMessages.movedUnder, { title, parent: under }),
    title,
    // Moved on since, on another device: it stays there.
    bringBack: () => parentNow() !== parent || store.change(id, { parent: before }),
    onUndone: focusAfter,
  });
};

/** `move` asks what a task is to go under and puts it there; `choice` is that dialog while it is open, to be put on the page. */
export const useMoveTask = (): {
  readonly move: (task: MovingTask) => void;
  readonly choice: ReactNode;
} => {
  const [moving, setMoving] = useState<MovingTask>();
  const store = useTaskStore();
  const notices = useNotices();
  return {
    move: setMoving,
    choice: moving !== undefined && (
      <MoveTaskDialog
        moving={moving}
        onEnd={(chosen) => {
          flushSync(() => setMoving(undefined));
          if (chosen !== undefined) moveTask(store, notices, moving, chosen);
        }}
      />
    ),
  };
};

/** 移到…底下: the tasks it can go under (`parentSearch`), each with those above it, and under none first. */
const MoveTaskDialog = (props: {
  readonly moving: MovingTask;
  readonly onEnd: (chosen: ParentChoice | undefined) => void;
}) => {
  const { id } = props.moving;
  const { file } = useTasks();
  const search = useMemo(
    () => parentSearch(file, id, t(tasksMessages.underNone), MOST_LISTED),
    [file, id],
  );
  return (
    <ChoiceDialog
      open
      kind="task"
      title={t(tasksMessages.moveTitle, { title: taskName(props.moving) })}
      placeholder={t(tasksMessages.moveFilter)}
      find={(query) => {
        const { found, total } = search.search(query);
        return {
          found: found.map(({ item, matches, placeMatches }) => ({
            id: item.parent ?? "",
            value: item,
            shows: (
              <span className="choice-dialog-task">
                <span className="choice-dialog-title">
                  <Marked text={item.title} ranges={matches} />
                </span>
                {item.above !== "" && (
                  <span className="choice-dialog-above">
                    <Marked text={item.above} ranges={placeMatches} />
                  </span>
                )}
              </span>
            ),
            note: item.current ? t(tasksMessages.currentPlace) : undefined,
          })),
          total,
        };
      }}
      action={t(tasksMessages.move)}
      onEnd={(chosen) => props.onEnd(chosen?.value)}
    />
  );
};
