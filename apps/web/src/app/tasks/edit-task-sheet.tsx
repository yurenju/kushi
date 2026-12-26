import { type RefObject, useId, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Day, type Task, taskName } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { BackIcon } from "../icons.tsx";
import { useBackCloses } from "../shell/back-closes.ts";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { type BoxLeft, useInPlaceBox } from "../shell/in-place-box.ts";
import { MenuList } from "../shell/menu-list.tsx";
import { hasFocusOnScreen } from "../shell/page-focus.ts";
import { SheetDays } from "./day-chips.tsx";
import { SheetFinishDays } from "./finish-day.tsx";
import { FolderNotice } from "./folder-notice.tsx";
import { focusNewSubtask, SubtaskList } from "./subtask-list.tsx";
import { TaskDescription, type TaskDescriptionHandle } from "./task-description.tsx";
import { rowIdOf } from "./task-focus.ts";
import { useTagSuggestions } from "./tag-suggestions.tsx";
import { taskActions } from "./task-menu.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { continueTyping, taskTitleId, typingProps } from "./task-title.tsx";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

type EditTaskProps = {
  readonly task: Task;
  /** For a subtask in the list of another's: the ID of that one. */
  readonly within: string | undefined;
  readonly today: Day;
  /** What the rows of the page are shown with. */
  readonly rows: Omit<TaskListProps, "onGoTo">;
};

/**
 * What a task's title opens in the phone layout (TaskPage in
 * docs/design-system.md): a Bottom Sheet with the title and the
 * description to edit, the days, its subtasks, and what ⋯ has on a computer.
 * A subtask in it shows in its place, and ‹ over it goes back up, as does the
 * system's back. Closing the sheet keeps what is typed, as
 * closing the row does there; only Esc in the title lets go of the title.
 */
export const EditTaskSheet = (
  props: EditTaskProps & {
    /** The ID of the task the page itself is of, if any: it is no row there. */
    readonly pageOf: string | undefined;
  },
) => {
  const { task, within, today, rows } = props;
  const { editing, subtasks, place } = rows;
  const store = useTaskStore();
  // The task it was opened from; the one edited may be any below that.
  const [topId] = useState(() =>
    within === undefined || within === props.pageOf ? task.id : within,
  );
  /** The list the row it was opened from is in, as in `TaskListProps`. */
  const topWithin = within === topId ? undefined : within;
  /** What is open on the page, for the other layout: that of the row. */
  const openId = topWithin ?? topId;
  const above = subtasks.above(task);
  const from = above.findIndex(({ id }) => id === topId);
  /** The tasks gone through to this one, the one it was opened from first. */
  const path = from === -1 ? [] : above.slice(from);
  const parent = path.at(-1);

  const opener = useRef<HTMLElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const description = useRef<TaskDescriptionHandle>(null);
  const content = useRef<HTMLDivElement>(null);
  // Asked as it is drawn: the dialog focuses something of its own choice as it opens.
  const [typedIn] = useState(() => (editing.isTyped() ? editing.lastFocused() : undefined));
  // Only what is being typed in: the keyboard comes with it.
  const focusOn = () => {
    if (typedIn === undefined) return content.current;
    if (typedIn === "title") return box.current;
    if (typedIn === "newSubtask") return { focus: () => focusNewSubtask(place, task.id) };
    return { focus: () => description.current?.focusAtEnd() };
  };
  useLayoutEffect(() => {
    opener.current = document.getElementById(taskTitleId(rowIdOf(place, topId, topWithin)));
  }, [place, topId, topWithin]);

  /** Ends it, where the sheet was opened from. */
  const end = () => editing.end(path[0] ?? task, true, topWithin);
  /** Shows the nearest task above again, one that is still there; false when there is none. */
  const goUp = (): boolean => {
    const { file } = store.getSnapshot();
    const now = path.flatMap(({ id }) => file.tasks.find((one) => one.id === id) ?? []);
    const back = now.findLast(({ deleted }) => !deleted);
    if (back === undefined) return false;
    editing.end(task, false, openId);
    editing.start(back, openId);
    return true;
  };

  const shown = useRef(task.id);
  const focusOnStep = useEffectEvent((last: string) => {
    // Up again: on the one it comes from, if that is still there.
    const row = document.getElementById(taskTitleId(rowIdOf(place, last, task.id)));
    if (row === null) content.current?.scrollIntoView({ block: "start" });
    else row.scrollIntoView({ block: "nearest" });
    (row ?? content.current)?.focus({ preventScroll: true });
  });
  useLayoutEffect(() => {
    if (shown.current === task.id) return;
    focusOnStep(shown.current);
    shown.current = task.id;
  }, [task.id]);

  return (
    <>
      <BottomSheet
        label={t(tasksMessages.editTask)}
        title={
          parent === undefined ? undefined : (
            <button
              type="button"
              className="task-sheet-up"
              aria-label={t(tasksMessages.backTo, { title: taskName(parent) })}
              onClick={goUp}
            >
              <BackIcon />
              <span>{taskName(parent)}</span>
            </button>
          )
        }
        opener={opener}
        onStepBack={parent === undefined ? undefined : goUp}
        onClose={() => {
          editing.keepTyped();
          end();
        }}
        focusOn={focusOn}
      >
        {(close) => (
          <EditTask
            // Each has boxes of its own.
            key={task.id}
            task={task}
            within={parent === undefined ? topWithin : openId}
            aboveId={parent?.id}
            today={today}
            rows={{
              ...rows,
              editing: { ...editing, start: (one) => editing.start(one, openId) },
            }}
            box={box}
            description={description}
            content={content}
            goUp={goUp}
            takeFocus={() => content.current?.focus({ preventScroll: true })}
            end={end}
            close={close}
          />
        )}
      </BottomSheet>
      {path.map(({ id }) => (
        <StepBack key={id} onBack={goUp} />
      ))}
    </>
  );
};

/** One step into the sheet: the system's back takes it back. After the sheet, whose own entry on the history comes first. */
const StepBack = (props: { readonly onBack: () => void }) => {
  useBackCloses(props.onBack);
  return null;
};

const EditTask = (
  props: EditTaskProps & {
    readonly box: RefObject<HTMLTextAreaElement | null>;
    readonly description: RefObject<TaskDescriptionHandle | null>;
    readonly content: RefObject<HTMLDivElement | null>;
    /** The ID of the task above it that `goUp` shows, which has its row then. */
    readonly aboveId: string | undefined;
    /** Shows the task above again; false when there is none in the sheet. */
    readonly goUp: () => boolean;
    /** Puts the focus in the sheet, on nothing to type in. */
    readonly takeFocus: () => void;
    /** Ends the editing, where the sheet was opened from. */
    readonly end: () => void;
    readonly close: () => void;
  },
) => {
  const { task, within, rows, box } = props;
  const { editing, folders } = rows;
  const store = useTaskStore();
  const { off } = useTasks();
  const reasonId = useId();
  const state = folders.stateOf(task);

  /** Closes the sheet, and then has `run` done on the page. */
  const closeThen = (run: () => void) => {
    props.close();
    // Drawn at once: in another group it is another row that takes the focus.
    flushSync(() => {
      // First: until then the page lists what it did, and a task deleted stays there.
      props.end();
      run();
    });
  };
  /** Goes back to the task above, or closes the sheet when there is none, and then has `run` done. */
  const goUpThen = (run: () => void) => {
    if (!flushSync(props.goUp)) {
      closeThen(run);
      return;
    }
    flushSync(run);
    // What had the focus may be gone by that.
    if (!hasFocusOnScreen()) props.takeFocus();
  };
  /** The task with the title typed, kept before what is chosen for it. */
  const kept = (): Task => {
    editing.keepTyped();
    // With the title it has by now, for the notice of a deletion.
    return store.getSnapshot().file.tasks.find(({ id }) => id === task.id) ?? task;
  };
  /** What is chosen and says something on the page, or asks: that is under the sheet. */
  const choose = (run: (task: Task) => void) => {
    const now = kept();
    closeThen(() => run(now));
  };
  const chooseAndGoUp = (run: (task: Task) => void) => {
    const now = kept();
    goUpThen(() => run(now));
  };
  const onEnd = (how: BoxLeft): boolean => {
    if (how === "escape") editing.letGo();
    else if (!editing.keepTyped()) return false;
    goUpThen(() => {});
    return true;
  };
  // Not its blur: a tap on a day leaves the title for the sheet, not the sheet.
  const { onKeyDown } = useInPlaceBox({ onEnd }).boxProps;
  const tags = useTagSuggestions(box);

  const openMainNote = (mainNote: NotePath, beside?: boolean) => {
    // Not kept, what is typed stays here: it would go with the page.
    if (editing.keepTyped()) choose(() => folders.onOpen(mainNote, beside));
  };

  // Only as it opens: from then on the box itself has what is typed.
  const goOn = useEffectEvent(() => continueTyping(box.current, editing));
  useLayoutEffect(() => {
    goOn();
  }, []);

  return (
    <div ref={props.content} className="task-sheet" tabIndex={-1}>
      <textarea
        ref={box}
        className="text-field edit-task-title"
        aria-label={t(tasksMessages.titleBox)}
        aria-describedby={off === undefined ? undefined : reasonId}
        rows={1}
        defaultValue={task.title}
        autoComplete="off"
        enterKeyHint="done"
        readOnly={off !== undefined}
        {...tags.boxProps}
        {...typingProps(editing)}
        onKeyDown={(event) => {
          if (!tags.onKey(event)) onKeyDown(event);
        }}
      />
      {tags.list}
      {state !== undefined && (
        <FolderNotice
          state={state}
          onOpen={openMainNote}
          onLink={
            off === undefined
              ? (folder) => choose((now) => folders.onLink(now, within, folder))
              : undefined
          }
          onUnlink={() => choose((now) => folders.onUnlink(now, within))}
        />
      )}
      {(task.folder === null || task.description !== "") && (
        <TaskDescription
          ref={props.description}
          startsWith={() => editing.typed()?.description ?? task.description}
          readOnly={off !== undefined}
          onType={(typed) => editing.onType({ description: typed })}
          onFocus={() => editing.onFocus("description")}
          onEscape={() => {
            if (editing.keepTyped()) goUpThen(() => {});
          }}
          onOpenLink={editing.keepTyped}
        />
      )}
      {off === undefined && task.status === "open" && (
        <SheetDays
          today={props.today}
          day={task.day}
          withNone
          onChoose={(day) => chooseAndGoUp(({ id }) => store.change(id, { day }))}
        />
      )}
      {off === undefined && task.status !== "open" && (
        <SheetFinishDays
          task={task}
          today={props.today}
          onChoose={(finishedOn) => chooseAndGoUp(({ id }) => store.change(id, { finishedOn }))}
        />
      )}
      <SubtaskList
        {...rows}
        folders={{ ...folders, onOpen: openMainNote }}
        task={task}
        within={task.id}
        onEscape={() => {
          if (editing.keepTyped()) goUpThen(() => {});
        }}
      />
      {off === undefined ? (
        <div className="edit-task-actions">
          <MenuList
            label={t(tasksMessages.actionsOf)}
            groups={taskActions(task, {
              onSetStatus: (status) =>
                chooseAndGoUp((now) => rows.onSetStatus?.(now, status, props.aboveId ?? within)),
              onMove: () => choose((now) => rows.onMove(now, within)),
              onLink: () => choose((now) => folders.onLink(now, within)),
              onUnlink: () => choose((now) => folders.onUnlink(now, within)),
              onDelete: () => choose((now) => rows.onDelete(now, within)),
            })}
            onChoose={(item) => item.run?.()}
          />
        </div>
      ) : (
        <div id={reasonId}>
          <TasksOffNotice off={off} onRetry={() => void store.read()} />
        </div>
      )}
    </div>
  );
};
