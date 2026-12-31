import { type ReactNode, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import {
  type Day,
  finishedDay,
  type Subtasks,
  type Tag,
  type Task,
  type TaskStatus,
  tagsBeside,
  taskName,
} from "@kushi/core/core/tasks/index.ts";
import { isCommandShiftOnly, isFoldControl } from "../../editor/view/index.ts";
import { ChevronRightIcon, FolderIcon } from "../icons.tsx";
import { useLeaving } from "../shell/leaving.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { FinishedDay } from "./finish-day.tsx";
import type { FoldedTasks } from "./folded-tasks.ts";
import { FolderNotice } from "./folder-notice.tsx";
import type { FolderState } from "./linked-folders.ts";
import { focusNewSubtask, SubtaskList } from "./subtask-list.tsx";
import { TaskCheck } from "./task-check.tsx";
import { isOverdueOn, TaskDate, TaskDay } from "./task-date.tsx";
import { dragsTask } from "./task-drag.tsx";
import { TaskDescription, type TaskDescriptionHandle } from "./task-description.tsx";
import { rowIdOf, type TaskPlace } from "./task-focus.ts";
import { TaskMenu } from "./task-menu.tsx";
import { TaskParents } from "./task-parents.tsx";
import { type OnTag, WithTags } from "./task-tags.tsx";
import {
  DescriptionMark,
  FolderMark,
  taskTagsId,
  TaskTitle,
  taskTitleId,
  TitleBox,
  type TitleBoxHandle,
} from "./task-title.tsx";
import type { TaskEditing } from "./use-task-editing.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

/** Gives a task another status, `within` as in `TaskListProps`. */
export type SetStatus = (task: Task, status: TaskStatus, within?: string) => void;

/** The row a page is left from: whose it is, and `within` as in `TaskListProps`. */
export type FromRow = { readonly task: Task; readonly within: string | undefined };

/** The folders tasks are linked to (連結目錄), and what is done about them, `within` as in `TaskListProps`. */
export type TaskFolders = {
  readonly stateOf: (task: Task) => FolderState | undefined;
  /** Goes to a main note (主筆記), or opens it `beside`; `from` a row of the phone layout, to come back to. */
  readonly onOpen: (mainNote: NotePath, beside?: boolean, from?: FromRow) => void;
  /** Asks what folder the task is to be linked to, or for a main note in `folder`, which has none. */
  readonly onLink: (task: Task, within?: string, folder?: NotePath) => void;
  readonly onUnlink: (task: Task, within?: string) => void;
};

/** What every task is shown with, whichever list it is in. */
export type TaskListProps = {
  readonly place: TaskPlace;
  readonly today: Day;
  /** The one day the list is of, when it is: a task on it need not say so. */
  readonly listDay?: Day;
  /** Whether a task on that day says that it is overdue. */
  readonly saysOverdue?: boolean;
  /** The one tag (標籤) the list is of, when it is: a task need not say it has it. */
  readonly tag?: Tag | undefined;
  /** Shows the tasks with a tag, one beside a task's name pressed. */
  readonly onTag: OnTag;
  /** Absent while tasks cannot be changed. */
  readonly onSetStatus: SetStatus | undefined;
  /** Opens the page a task has of its own in the phone layout (任務內頁), left from the row `from`. */
  readonly onOpenPage: (task: Task, from: FromRow) => void;
  /** Opens a task over the page on a computer (任務的對話框) where a row has no room for it; left out, it opens in its place. */
  readonly onOpenOver?: (task: Task) => void;
  /** Goes to the task right above a subtask, in place of the one shown; left out, `onGoTo` has it. */
  readonly onOpenParent?: (parent: Task) => void;
  readonly onDelete: (task: Task, within?: string) => void;
  /** Asks what the task is to go under (`useMoveTask`). */
  readonly onMove: (task: Task, within?: string) => void;
  readonly folders: TaskFolders;
  readonly editing: TaskEditing;
  /** Which tasks are under which. */
  readonly subtasks: Subtasks;
  /** The tasks finished on this page, which stay where they were until it is left (`useFinishedHere`). */
  readonly inPlace: ReadonlySet<string>;
  readonly folded: FoldedTasks;
  /** Goes to where a subtask belongs, `above` being the tasks above it, the topmost first. */
  readonly onGoTo: (above: readonly Task[]) => void;
  /** For the rows of a `SubtaskList`: the ID of the task it is of, at the top. */
  readonly within?: string;
};

type TaskRowProps = TaskListProps & {
  readonly task: Task;
  /** What is under a subtask's row while it is not open, its own subtasks: drawn unless it is folded. */
  readonly below?: ReactNode;
  /** Whether the row says where its subtask belongs though it is one of a `SubtaskList`. */
  readonly saysParents?: boolean;
  /** For the `SubtaskList` in it, as there. */
  readonly underFinished?: boolean;
};

/**
 * A task in a list: its box, its title, its day and its ⋯, each a component
 * of its own; before the day, how many of its subtasks are done, and under
 * the title of a subtask listed apart from its parent, where it belongs. A
 * click on the title opens it in its place, its subtasks under it, or goes
 * to its main note (主筆記) when it has one; where the list says so
 * (`onOpenOver`), it opens over the page instead. In the phone layout the title,
 * the day under it, opens the page of its own the task has (`TaskDetail`)
 * instead, which has the rest.
 */
export const TaskRow = (props: TaskRowProps) => {
  const { task, within, folders } = props;
  const onSetStatus = statusSetter(props);
  const rowId = rowIdOf(props.place, task.id, within);
  const mainNote = mainNoteOf(props, task);
  const phone = usePhoneLayout();
  if (phone) {
    return (
      <>
        <li id={rowId} className="task-row" data-task-state={task.status}>
          <Fold {...props} />
          <TaskCheck task={task} rowId={rowId} onSetStatus={onSetStatus} />
          <button
            type="button"
            id={taskTitleId(rowId)}
            className="task-open"
            aria-describedby={
              tagsBeside(task, props.tag).length === 0 ? undefined : taskTagsId(rowId)
            }
            onClick={(event) => {
              if (mainNote === undefined) props.onOpenPage(task, { task, within });
              else folders.onOpen(mainNote, isCommandShiftOnly(event), { task, within });
            }}
          >
            <WithTags task={task} tagsId={taskTagsId(rowId)} known={props.tag} described>
              <span className="task-title">
                {taskName(task)}
                <DescriptionMark task={task} />
                <FolderMark task={task} />
              </span>
            </WithTags>
            <TaskProgress {...props} />
            <PhoneDay {...props} />
          </button>
          <Belongs {...props} />
        </li>
        <Below {...props} />
      </>
    );
  }
  return (
    <>
      <WideRow {...props} />
      <Below {...props} />
    </>
  );
};

/**
 * The day under the title in the phone layout, or the one a finished task was
 * done or cancelled on; to be changed on its page. Not 今天 again, under
 * the group's name, nor a daily note's own day. Subtasks under theirs say it,
 * and so do those in 已完成, which are of any day.
 */
const PhoneDay = (props: TaskRowProps) => {
  const { task, today, listDay, within, inPlace } = props;
  const isFinished = task.status !== "open";
  const isUnderToday = within === undefined && (!isFinished || inPlace.has(task.id));
  const known = listDay ?? (isUnderToday ? today : undefined);
  if (isFinished) {
    if (finishedDay(task) === known) return null;
    return (
      <>
        {" "}
        <span className="task-date task-finished-day">
          <FinishedDay task={task} today={today} />
        </span>
      </>
    );
  }
  const overdueHere = props.saysOverdue === true && isOverdueOn(task, listDay, today);
  if (task.day === null || (task.day === known && !overdueHere)) return null;
  return (
    <>
      {" "}
      <span className="task-date">
        <TaskDay task={task} today={today} overdueHere={overdueHere} />
      </span>
    </>
  );
};

/** The main note a click on `task` goes to; undefined while it does not have one that opens. */
const mainNoteOf = ({ folders }: TaskListProps, task: Task): NotePath | undefined => {
  const state = folders.stateOf(task);
  return state?._tag === "Opens" ? state.mainNote : undefined;
};

/** Whether the row is open, the task edited in it or a subtask of its. */
const isOpen = ({ editing, task, within }: TaskRowProps): boolean =>
  within === undefined
    ? editing.openId === task.id
    : editing.taskId === task.id && editing.openId === within;

/** What is under a subtask's row, its own subtasks. */
const Below = (props: TaskRowProps) => {
  const { below, folded, task } = props;
  const phone = usePhoneLayout();
  if (below === undefined || folded.has(task.id) || (!phone && isOpen(props))) return null;
  return <li className="task-below">{below}</li>;
};

const statusSetter = ({ onSetStatus, task, within }: TaskRowProps) =>
  onSetStatus && ((status: TaskStatus) => onSetStatus(task, status, within));

/** How many of the task's subtasks are done, when there are any that count. */
const TaskProgress = ({ task, subtasks }: TaskRowProps) => {
  const progress = subtasks.progressOf(task);
  if (progress === undefined) return null;
  const { done, all } = progress;
  return (
    <span
      className="task-progress"
      role="img"
      aria-label={t(tasksMessages.progressLabel, { count: all, done })}
    >
      {t(tasksMessages.progress, { done, all })}
    </span>
  );
};

/** Where a subtask belongs, unless its row is under its parent's. */
const Belongs = (props: TaskRowProps) => {
  const { task, within, saysParents, subtasks } = props;
  const above = within === undefined || saysParents === true ? subtasks.above(task) : [];
  return above.length > 0 && <ParentsOf {...props} of={task} above={above} />;
};

/**
 * Those above a task: a click goes to the main note of the nearest that has one, or to the topmost.
 * In a `SubtaskList`, whose own task is open already, it goes to none but those in there.
 * In the phone layout, where each task has a page of its own, it goes to the nearest, as it does
 * in the dialog of one (`onOpenParent`).
 */
export const ParentsOf = (
  props: TaskListProps & { readonly of: Task; readonly above: readonly Task[] },
) => {
  const { of: task, above, within, folders, onGoTo } = props;
  const phone = usePhoneLayout();
  // All of them when `within` is none of them, or not there.
  const here = above.slice(above.findIndex(({ id }) => id === within) + 1);
  const parent = here.at(-1);
  const { onOpenParent } = props;
  const mainNote = (phone ? here.slice(-1) : here)
    .map((one) => mainNoteOf(props, one))
    .findLast((path) => path);
  return (
    <TaskParents
      above={above}
      onGoTo={(event) => {
        // Not kept, what is typed would go with the page.
        if (!props.editing.keepTyped()) return;
        const from = phone ? { task, within } : undefined;
        if (onOpenParent !== undefined && parent !== undefined) onOpenParent(parent);
        else if (mainNote !== undefined) folders.onOpen(mainNote, isCommandShiftOnly(event), from);
        else if (from !== undefined && parent !== undefined) props.onOpenPage(parent, from);
        else onGoTo(here);
      }}
    />
  );
};

/** Before a subtask that has its own under it: hides them, and shows them again. */
const Fold = ({ task, below, folded }: TaskRowProps) =>
  below !== undefined && (
    <button
      type="button"
      className="task-fold"
      aria-expanded={!folded.has(task.id)}
      aria-label={t(tasksMessages.subtasksOf, { title: taskName(task) })}
      onClick={() => folded.toggle(task.id)}
    >
      <ChevronRightIcon />
    </button>
  );

/**
 * The row where there is room for all of it: open, its title and its
 * description are edited there. While a subtask in it is edited instead, it
 * stays open, both only shown, until one is pressed.
 */
const WideRow = (props: TaskRowProps) => {
  const { task, today, editing, within, folders, onOpenOver } = props;
  const state = folders.stateOf(task);
  const mainNote = mainNoteOf(props, task);
  const editable = props.onSetStatus !== undefined;
  const onSetStatus = statusSetter(props);
  const rowId = rowIdOf(props.place, task.id, within);
  const edited = editing.taskId === task.id && editing.openId === (within ?? task.id);
  const open = isOpen(props);
  const nested = within !== undefined;
  const overdueHere = props.saysOverdue === true && isOverdueOn(task, props.listDay, today);
  // A linked task's is its main note; one it was given since is still there to read.
  const hasDescription = task.folder === null || task.description !== "";
  const row = useRef<HTMLLIElement>(null);
  const title = useRef<TitleBoxHandle>(null);
  const description = useRef<TaskDescriptionHandle>(null);
  useLeaving(row, open, () => void editing.finish(within));
  /** Closes it, by a key. */
  const close = () => editing.end(task, true, within);

  // As it opens: where it was typed in last, in the other layout it may be.
  const focusFirst = () => {
    const field = editing.lastFocused();
    if (field === "description") description.current?.focusAtEnd();
    else if (field === "newSubtask") focusNewSubtask(props.place, task.id);
    else title.current?.focusAtEnd();
  };

  // What is said of this row alone is not of those in it.
  const { below: _below, saysParents: _parents, ...shown } = props;
  return (
    <li
      ref={row}
      id={rowId}
      className="task-row"
      data-task-state={task.status}
      data-expanded={open ? "" : undefined}
      data-overdue={overdueHere ? "" : undefined}
      // One done is shown on the day it was done, and in an open one a drag selects what is typed.
      {...(editable && task.status === "open" && !open && !edited ? dragsTask(task) : {})}
      onMouseDown={(event) => {
        // Between its parts there is nothing to press: what is typed in keeps the focus.
        if (open && event.target === event.currentTarget) event.preventDefault();
      }}
    >
      {nested && !open && <Fold {...props} />}
      <TaskCheck task={task} rowId={rowId} onSetStatus={onSetStatus} />
      {edited ? (
        <TitleBox
          ref={title}
          task={task}
          readOnly={!editable}
          editing={editing}
          onEnd={close}
          onDown={() => description.current?.focusAtStart()}
        />
      ) : (
        <TaskTitle
          task={task}
          rowId={rowId}
          opens={
            onOpenOver !== undefined
              ? "over"
              : mainNote !== undefined
                ? "mainNote"
                : editable
                  ? "toEdit"
                  : "toRead"
          }
          overdue={overdueHere}
          tag={props.tag}
          onTag={props.onTag}
          onOpen={(event) => {
            if (onOpenOver !== undefined) onOpenOver(task);
            else if (mainNote === undefined) editing.start(task, within);
            else folders.onOpen(mainNote, isCommandShiftOnly(event));
          }}
        />
      )}
      {!open && <TaskProgress {...props} />}
      <TaskDate
        task={task}
        rowId={rowId}
        today={today}
        listDay={props.listDay}
        saysOverdue={props.saysOverdue}
        beforeChange={() => editing.finishFor(task, within)}
      />
      {onSetStatus !== undefined && (
        <TaskMenu
          task={task}
          onSetStatus={onSetStatus}
          onMove={() => props.onMove(task, within)}
          onLink={() => folders.onLink(task, within)}
          onUnlink={() => folders.onUnlink(task, within)}
          onDelete={() => props.onDelete(task, within)}
        />
      )}
      <Belongs {...props} />
      {open && state !== undefined && (
        <FolderNotice
          state={state}
          onOpen={folders.onOpen}
          onLink={editable ? (folder) => folders.onLink(task, within, folder) : undefined}
          onUnlink={() => folders.onUnlink(task, within)}
        />
      )}
      {edited && hasDescription && (
        <TaskDescription
          ref={description}
          of={task.id}
          startsWith={() => editing.typed()?.description ?? task.description}
          readOnly={!editable}
          onType={(typed) => editing.onType({ description: typed })}
          onFocus={() => editing.onFocus("description")}
          onUp={() => title.current?.focusAtEnd()}
          onEscape={() => {
            if (editing.keepTyped()) close();
          }}
          onOpenLink={editing.keepTyped}
        />
      )}
      {edited && <Opened onOpened={focusFirst} />}
      {open && !edited && hasDescription && (
        <DescriptionShown
          // The editor has the text once it is there: another text is another one.
          key={task.description}
          task={task}
          editable={editable}
          onEdit={() => editing.start(task, within, "description")}
          onOpenLink={editing.keepTyped}
        />
      )}
      {open && (
        <SubtaskList
          {...shown}
          within={within ?? task.id}
          onEscape={() => {
            if (editing.keepTyped()) close();
          }}
        />
      )}
      {open && editable && task.folder === null && (
        <button
          type="button"
          className="link-folder-button"
          onClick={() => folders.onLink(task, within)}
        >
          <FolderIcon />
          {t(taskFoldersMessages.link)}
        </button>
      )}
    </li>
  );
};

/** Tells once what is before it in the row is there, each time that is new: in development React puts it there twice. */
export const Opened = (props: { readonly onOpened: () => void }) => {
  const onOpened = useEffectEvent(props.onOpened);
  useLayoutEffect(() => onOpened(), []);
  return null;
};

/** The description of a task that is open while a subtask in its row is edited: pressed, it is edited. */
const DescriptionShown = (props: {
  readonly task: Task;
  readonly editable: boolean;
  readonly onEdit: () => void;
  /** As `TaskDescription` has it, of what is typed in the subtask. */
  readonly onOpenLink: () => boolean;
}) => (
  // The editor in it takes the keyboard's focus, which is as good as the press.
  <div
    className="task-description-shown"
    role="presentation"
    onMouseDownCapture={(event) => {
      // Not the editor's: it would take the focus, and be gone in the middle of the press.
      event.preventDefault();
      event.stopPropagation();
    }}
    // What folds a part of it only does that.
    onClick={({ target }) => {
      if (!isFoldControl(target)) props.onEdit();
    }}
    onFocus={({ target }) => {
      if (!isFoldControl(target)) props.onEdit();
    }}
  >
    <TaskDescription
      of={props.task.id}
      startsWith={() => props.task.description}
      readOnly
      hint={t(props.editable ? tasksMessages.addDescription : tasksMessages.noDescription)}
      onType={() => {}}
      onEscape={() => {}}
      onOpenLink={props.onOpenLink}
    />
  </div>
);
