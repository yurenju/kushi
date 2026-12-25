import { type RefObject, useId, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Day, Task } from "@kushi/core/core/tasks/index.ts";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { type BoxLeft, useInPlaceBox } from "../shell/in-place-box.ts";
import { MenuList } from "../shell/menu-list.tsx";
import { FolderNotice } from "./folder-notice.tsx";
import { SheetDays } from "./day-chips.tsx";
import { taskActions } from "./task-menu.tsx";
import { rowIdOf } from "./task-focus.ts";
import type { SetStatus, TaskFolders } from "./task-row.tsx";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TaskDescription, type TaskDescriptionHandle } from "./task-description.tsx";
import { continueTyping, taskTitleId, typingProps } from "./task-title.tsx";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import type { TaskEditing } from "./use-task-editing.ts";

type EditTaskProps = {
  readonly task: Task;
  /** For a subtask in the list of another's: the ID of that one. */
  readonly within: string | undefined;
  readonly folders: TaskFolders;
  readonly today: Day;
  readonly editing: TaskEditing;
  readonly onSetStatus: SetStatus;
  readonly onMove: (task: Task, within?: string) => void;
  readonly onDelete: (task: Task, within?: string) => void;
};

/**
 * What a task's title opens in the phone layout (TaskPage in
 * docs/design-system.md): a Bottom Sheet with the title and the
 * description to edit, the days, and what ⋯ has on a computer. Closing it keeps both as typed, as
 * closing the row does there; only Esc in the title lets go of the title.
 */
export const EditTaskSheet = (props: EditTaskProps) => {
  const { task, within, editing } = props;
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
    return { focus: () => description.current?.focusAtEnd() };
  };
  useLayoutEffect(() => {
    opener.current = document.getElementById(taskTitleId(rowIdOf(task.id, within)));
  }, [task.id, within]);
  return (
    <BottomSheet
      label="編輯任務"
      opener={opener}
      onClose={() => {
        editing.keepTyped();
        editing.end(task, true, within);
      }}
      focusOn={focusOn}
    >
      {(close) => (
        <EditTask {...props} box={box} description={description} content={content} close={close} />
      )}
    </BottomSheet>
  );
};

const EditTask = (
  props: EditTaskProps & {
    readonly box: RefObject<HTMLTextAreaElement | null>;
    readonly description: RefObject<TaskDescriptionHandle | null>;
    readonly content: RefObject<HTMLDivElement | null>;
    readonly close: () => void;
  },
) => {
  const { task, within, folders, editing, box } = props;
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
      editing.end(task, true, within);
      run();
    });
  };
  /** The same for what is chosen in the sheet, the title typed kept before it. */
  const choose = (run: (task: Task) => void) => {
    editing.keepTyped();
    // With the title it has by now, for the notice of a deletion.
    const now = store.getSnapshot().file.tasks.find(({ id }) => id === task.id) ?? task;
    closeThen(() => run(now));
  };
  const onEnd = (how: BoxLeft): boolean => {
    if (how === "escape") editing.letGo();
    else if (!editing.keepTyped()) return false;
    closeThen(() => {});
    return true;
  };
  // Not its blur: a tap on a day leaves the title for the sheet, not the sheet.
  const { onKeyDown } = useInPlaceBox({ onEnd }).boxProps;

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
        aria-label="任務的標題"
        aria-describedby={off === undefined ? undefined : reasonId}
        rows={1}
        defaultValue={task.title}
        autoComplete="off"
        enterKeyHint="done"
        readOnly={off !== undefined}
        {...typingProps(editing)}
        onKeyDown={onKeyDown}
      />
      {state !== undefined && (
        <FolderNotice
          state={state}
          onOpen={(mainNote) => {
            // Not kept, what is typed stays here: it would go with the page.
            if (editing.keepTyped()) choose(() => folders.onOpen(mainNote));
          }}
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
            if (editing.keepTyped()) closeThen(() => {});
          }}
          onOpenLink={editing.keepTyped}
        />
      )}
      {off === undefined ? (
        <>
          {task.status === "open" && (
            <SheetDays
              today={props.today}
              day={task.day}
              withNone
              onChoose={(day) => choose(({ id }) => store.change(id, { day }))}
            />
          )}
          <div className="edit-task-actions">
            <MenuList
              label="這個任務的動作"
              groups={taskActions(task, {
                onSetStatus: (status) => choose((now) => props.onSetStatus(now, status, within)),
                onMove: () => choose((now) => props.onMove(now, within)),
                onLink: () => choose((now) => folders.onLink(now, within)),
                onUnlink: () => choose((now) => folders.onUnlink(now, within)),
                onDelete: () => choose((now) => props.onDelete(now, within)),
              })}
              onChoose={(item) => item.run?.()}
            />
          </div>
        </>
      ) : (
        <div id={reasonId}>
          <TasksOffNotice off={off} onRetry={() => void store.read()} />
        </div>
      )}
    </div>
  );
};
