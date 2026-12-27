import { useRouteContext } from "@tanstack/react-router";
import { useRef, useEffect, useEffectEvent, useMemo, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  groupTagged,
  groupTasks,
  hasTag,
  type Tag,
  type Task,
  writtenTag,
} from "@kushi/core/core/tasks/index.ts";
import {
  taskPageAt,
  taskShownIn,
  useMayTakeFocus,
  useOpening,
  usePaneItem,
} from "../panes/panes.tsx";
import { taskPageWith, taskSearchOf } from "../panes/task-page-item.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { FinishedTasks } from "./finished-tasks.tsx";
import { NewTask, NO_DRAFT, type TaskDraft } from "./new-task.tsx";
import { TagFilter } from "./tag-filter.tsx";
import { tagsMessages } from "./tags.messages.ts";
import { TaskDetail } from "./task-detail.tsx";
import { TaskGroup } from "./task-group.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks } from "./task-store.ts";
import { lastTaskView, rememberTaskView, type TaskView, taskViewOf } from "./task-view.ts";
import { TaskViewChoice } from "./task-view-choice.tsx";
import { useLinkFolder } from "./use-link-folder.tsx";
import { useFinishedHere } from "./use-task-status.ts";
import { useTaskList } from "./use-task-list.tsx";
import { WeekView } from "./week-view.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { daysMessages } from "../days/days.messages.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** What of the task page is still there on coming back from the page of a task, or from the other of its two views. */
type TaskPageKept = {
  readonly draft: TaskDraft;
  readonly onDraft: (draft: TaskDraft) => void;
  readonly week: Day | undefined;
  readonly onWeek: (first: Day) => void;
  readonly dayDrafts: Map<Day, string>;
  readonly finishedOpen: boolean;
  readonly onFinishedOpen: (open: boolean) => void;
  readonly inPlace: ReadonlySet<string>;
  /** A folder half named goes on as the window crosses 720px, on the other of the pages. */
  readonly linking: ReturnType<typeof useLinkFolder>;
};

/**
 * What shows the tasks: the task page (`TaskLists`), or in the phone layout
 * the page of the one the pane is at (`TaskDetail`).
 */
export const TaskPage = () => {
  const { clock } = useRouteContext({ from: "__root__" });
  const item = usePaneItem();
  const phone = usePhoneLayout();
  const id = taskShownIn(item);
  const [draft, setDraft] = useState(NO_DRAFT);
  const [week, setWeek] = useState<Day>();
  const [dayDrafts] = useState(() => new Map<Day, string>());
  const [finishedOpen, setFinishedOpen] = useState(false);
  // The page of a task is on the way: what was finished in the list is where it was after that.
  const view = id === undefined ? item.params?.["view"] : undefined;
  const [lastView, setLastView] = useState(view);
  if (view !== undefined && view !== lastView) setLastView(view);
  const inPlace = useFinishedHere(useTasks(), view ?? lastView);
  const linking = useLinkFolder();
  const shown =
    phone && id !== undefined ? (
      <TaskDetail key={id} id={id} clock={clock} inPlace={inPlace} linking={linking} />
    ) : (
      <TaskLists
        clock={clock}
        kept={{
          draft,
          onDraft: setDraft,
          week,
          onWeek: setWeek,
          dayDrafts,
          finishedOpen,
          onFinishedOpen: setFinishedOpen,
          inPlace,
          linking,
        }}
      />
    );
  return (
    <>
      {shown}
      {linking.dialogs}
    </>
  );
};

/**
 * The task page (任務頁, TaskPage in docs/design-system.md), its tasks shown
 * as 清單 or 一週 (`TaskView`). Which one is of the pane, and stays with it;
 * where nothing says, it is the one last chosen on this device.
 */
const TaskLists = (props: { readonly clock: Clock; readonly kept: TaskPageKept }) => {
  const { clock, kept } = props;
  const { params } = usePaneItem();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const opening = useOpening();
  const asked = params?.["open"] === undefined ? taskViewOf(params?.["view"]) : "list";
  const [last] = useState(lastTaskView);
  const view = asked ?? last;
  const show = useEffectEvent((next: TaskView) =>
    opening.turnInto(taskPageWith({ ...params, view: next })),
  );
  useEffect(() => {
    // Said from then on: another pane's choice does not change this one's when the app opens again.
    if (asked === undefined) show(last);
  }, [asked, last]);
  const choose = (next: TaskView) => {
    rememberTaskView(next);
    opening.turnInto(taskPageWith({ ...params, view: next }));
  };
  /** 篩選標籤: has the focus when a tag beside a task was pressed, which is not there any more. */
  const filterButton = useRef<HTMLButtonElement>(null);
  // Kept while 一週 is shown, which has all tasks, for the way back.
  const { tag } = taskSearchOf(params ?? {});
  const filter = (chosen: Tag | undefined) =>
    opening.turnInto(taskPageWith({ view: "list", tag: chosen }));
  return (
    <div className="task-page" data-view={view}>
      <div className="task-page-head">
        <h1 ref={heading}>{t(tasksMessages.title)}</h1>
        <TaskViewChoice view={view} onChoose={choose} />
        {view === "list" && <TagFilter button={filterButton} tag={tag} onChoose={filter} />}
      </div>
      {view === "week" ? (
        <WeekView clock={clock} turnedTo={kept.week} onTurn={kept.onWeek} drafts={kept.dayDrafts} />
      ) : (
        <TaskGroups
          clock={clock}
          tag={tag}
          kept={kept}
          onFilter={(chosen) => {
            filterButton.current?.focus();
            filter(chosen);
          }}
        />
      )}
    </div>
  );
};

/**
 * 清單: what adds tasks (`NewTask`), then 今天, 之後, 沒排日期 and 已完成,
 * each only while it has any; of one tag alone when it is filtered.
 */
const TaskGroups = (props: {
  readonly clock: Clock;
  /** The one tag (標籤) whose tasks are listed; undefined for all of them. */
  readonly tag: Tag | undefined;
  readonly onFilter: (tag: Tag) => void;
  readonly kept: TaskPageKept;
}) => {
  const { tag, onFilter, kept } = props;
  /** The ID of a task to open as the page does, for who comes from one of its subtasks. */
  const wanted = usePaneItem().params?.["open"];
  const opening = useOpening();
  /** The last such, for the way back to its page as the window gets narrow. */
  const [cameFor, setCameFor] = useState(wanted);
  if (wanted !== undefined && wanted !== cameFor) setCameFor(wanted);
  const { today, listed, inPlace, rows, over } = useTaskList(props.clock, {
    inPlace: kept.inPlace,
    linking: kept.linking,
    cameFor,
  });
  const { subtasks } = rows;
  const groups = useMemo(
    () =>
      tag === undefined
        ? groupTasks(listed.file, listed.today, inPlace, subtasks)
        : groupTagged(listed.file, tag, listed.today, inPlace),
    [listed, inPlace, subtasks, tag],
  );

  const openTask = (task: Task) => {
    // One listed under the task at the top alone opens in the row of that.
    const listedAs = [task, ...subtasks.above(task).toReversed()].find(({ id }) =>
      Object.values(groups).some((group) => group.some((one) => one.id === id)),
    );
    // Its row is to be there for the focus.
    if (groups.finished.some(({ id }) => id === listedAs?.id)) kept.onFinishedOpen(true);
    rows.editing.start(task, listedAs?.id === task.id ? undefined : listedAs?.id);
  };
  const list: TaskListProps = {
    ...rows,
    tag,
    onTag: (chosen, beside) => {
      if (beside) rows.onTag(chosen, beside);
      // Closed first: open, a task may not be in the list any more.
      else if (rows.editing.finish()) onFilter(chosen);
    },
    onGoTo: ([top]) => {
      if (top === undefined) return;
      // Not of this tag, it is in the list of all.
      if (tag === undefined || hasTag(top, tag)) openTask(top);
      else opening.turnInto(taskPageAt(top.id));
    },
  };
  const { file, off } = useTasks();
  const mayTakeFocus = useMayTakeFocus();
  const isRead = off?._tag !== "NotRead";
  const openWanted = useEffectEvent((id: string) => {
    const task = file.tasks.find((one) => one.id === id && !one.deleted);
    if (task !== undefined) openTask(task);
  });
  useEffect(() => {
    if (wanted === undefined || !isRead) return;
    // Open, it has the focus: not for who went on in another pane before this one was there.
    const opens = mayTakeFocus();
    // Only once: not again for who comes back to the page, nor in a pane split off it.
    opening.turnInto(taskPageAt(undefined));
    if (opens) queueMicrotask(() => openWanted(wanted));
  }, [wanted, isRead, opening, mayTakeFocus]);
  return (
    <>
      <NewTask today={today} tag={tag} draft={kept.draft} onDraft={kept.onDraft} />
      {tag !== undefined &&
        off === undefined &&
        !Object.values(groups).some((tasks) => tasks.length > 0) && (
          <p className="tasks-none">{t(tagsMessages.noneTagged, { tag: writtenTag(tag) })}</p>
        )}
      {groups.today.length > 0 && (
        <TaskGroup name={t(daysMessages.today)} tasks={groups.today} {...list} />
      )}
      {groups.later.length > 0 && (
        <TaskGroup name={t(tasksMessages.laterGroup)} tasks={groups.later} {...list} />
      )}
      {groups.undated.length > 0 && (
        <TaskGroup name={t(tasksMessages.undatedGroup)} tasks={groups.undated} {...list} />
      )}
      <FinishedTasks
        tasks={groups.finished}
        open={kept.finishedOpen}
        onOpen={kept.onFinishedOpen}
        {...list}
      />
      {over}
    </>
  );
};
