import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import type { Task } from "@kushi/core/core/tasks/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { dragsFile } from "../canvas/drags-file.ts";
import { taskPageAt, useOpening, usePaneSelf } from "../panes/panes.tsx";
import { useLeaving } from "../shell/leaving.ts";
import { useHeadingFocus } from "../shell/page-focus.ts";
import type { NoteNameHandle } from "../vault/note-name.tsx";
import { useSaving } from "../vault/saving-context.ts";
import { TaskHead, TaskSubtasks } from "./task-head.tsx";
import { MenuOfTask } from "./task-menu.tsx";
import type { TaskListProps } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import type { TitleBoxHandle } from "./task-title.tsx";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useTaskList } from "./use-task-list.tsx";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { taskFoldersMessages } from "./task-folders.messages.ts";

type MainNoteTopProps = {
  /** The ID of the task whose main note it is. */
  readonly taskId: string;
  /** Where the main note is. */
  readonly path: NotePath;
  readonly clock: Clock;
  readonly nameRef: RefObject<NoteNameHandle | null>;
};

/**
 * What a main note (主筆記) has above its text (專案畫面 in
 * docs/design-system.md), in place of the note's name: its task's title, day,
 * tags and subtasks. None of it is in the note.
 */
export const MainNoteTop = (props: MainNoteTopProps) => {
  const { taskId } = props;
  const store = useTaskStore();
  const { off } = useTasks();
  const { listed, rows, moveIn, over } = useTaskList(props.clock, { pageOf: taskId });
  const opening = useOpening();
  const task = listed.file.tasks.find(({ id }) => id === taskId);
  if (task === undefined) return null;
  const list: TaskListProps = {
    ...rows,
    onGoTo: ([top]) => opening.open(taskPageAt(top?.id)),
  };
  const editable = rows.onSetStatus !== undefined;
  return (
    <div className="daily-tasks main-note-top">
      <Head {...props} task={task} list={list} />
      <TaskSubtasks task={task} list={list} />
      {off !== undefined && <TasksOffNotice off={off} onRetry={() => void store.read()} />}
      {task.description !== "" && (
        <section className="stray-description" aria-label={t(taskFoldersMessages.strayLabel)}>
          <p className="stray-description-why">{t(taskFoldersMessages.strayWhy)}</p>
          <p className="stray-description-text">{task.description}</p>
          {editable && (
            <button type="button" className="button" onClick={() => void moveIn(task, props.path)}>
              {t(taskFoldersMessages.moveIn)}
            </button>
          )}
        </section>
      )}
      {over}
    </div>
  );
};

/** The task itself: its box, its title, edited where it is, its ⋯, the tasks above it, its day and its tags. */
const Head = (props: MainNoteTopProps & { readonly task: Task; readonly list: TaskListProps }) => {
  const { task, path, nameRef, list } = props;
  const { editing } = list;
  const { openNotes } = useSaving();
  const pane = usePaneSelf();
  const heading = useHeadingFocus<HTMLHeadingElement>();
  const head = useRef<HTMLElement>(null);
  const title = useRef<TitleBoxHandle>(null);
  const onSetStatus = list.onSetStatus;
  const editable = onSetStatus !== undefined;
  const edited = editing.taskId === task.id;
  useLeaving(head, edited, () => void editing.finish());

  const edit = () => {
    if (edited) title.current?.focusAtEnd();
    else if (editable) editing.start(task);
    return editable;
  };
  const toText = () => {
    editing.end(task, false);
    openNotes.get(path)?.inPane(pane.id)?.focusAtStart();
  };
  const latest = useRef(edit);
  useEffect(() => {
    latest.current = edit;
  });
  // ↑ from the note's first row, and 改名: a main note is called as its task.
  useImperativeHandle(nameRef, () => ({ focusAtEnd: () => latest.current() }), []);
  useEffect(
    () =>
      openNotes.addNameEditor(path, {
        of: "name",
        inUse: pane.inUse,
        edit: () => void latest.current(),
      }),
    [openNotes, path, pane],
  );

  return (
    <TaskHead
      ref={head}
      heading={heading}
      title={title}
      task={task}
      list={list}
      titleProps={dragsFile(path)}
      onEdit={edit}
      onOpened={() => title.current?.focusAtEnd()}
      onEnd={toText}
      onDown={() => {
        if (editing.keepTyped()) toText();
      }}
      menu={onSetStatus !== undefined && <MenuOfTask task={task} list={list} />}
    />
  );
};
