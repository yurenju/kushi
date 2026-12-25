import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  cleanDescription,
  cleanTitle,
  type Day,
  type Task,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import { focusOnPage } from "../shell/page-focus.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { boxBeside, focusOnTasks } from "./task-focus.ts";
import { taskTitleId } from "./task-title.tsx";
import type { TasksShown, TaskStore } from "./task-store.ts";

/** What of a task is typed. */
export type TaskText = Pick<Task, "title" | "description">;

/** Editing the tasks where they are listed: their titles and their descriptions (說明). */
export type TaskEditing = {
  /** The ID of the task being edited, if any; one at a time. */
  readonly taskId: string | undefined;
  /** Begins with `task`, unless what is typed in another cannot be kept. */
  readonly start: (task: Task) => void;
  /** What is typed so far, for the boxes that show it; undefined while none is edited. */
  readonly typed: () => TaskText | undefined;
  /** Whether anything typed is other than it was. */
  readonly isTyped: () => boolean;
  /** Tells what is typed; `composing` while the end of it is an input method's, half composed. */
  readonly onType: (typed: Partial<TaskText>, composing?: boolean) => void;
  /** Which of the two last had the focus, for the other layout to give it to; undefined for neither. */
  readonly lastFocused: () => keyof TaskText | undefined;
  readonly onFocus: (field: keyof TaskText) => void;
  /**
   * Keeps what is typed, in one change, a title unless it is blank. False
   * when it could not be, the tasks being off: it is not in the file then.
   */
  readonly keepTyped: () => boolean;
  /**
   * Lets go of the title typed (Esc in it), which is again as it was when the
   * editing began, and keeps the description.
   */
  readonly letGo: () => void;
  /**
   * Editing is over. What could not be kept, the tasks being off, is typed
   * again when the task is next opened on this page. `refocus` when it was by a key, so the focus goes back to the title.
   */
  readonly end: (task: Task, refocus: boolean) => void;
  /**
   * Keeps what is typed and ends the editing, the page drawn anew at once:
   * before anything else is done. False when it could not be kept.
   */
  readonly finish: () => boolean;
};

/** What tasks are listed from. */
type Listed = { readonly file: TasksFile; readonly today: Day };

/** A task half edited. */
type Draft = {
  /** The task, as it was when that began. */
  readonly task: Task;
  readonly typed: TaskText;
  /** What is typed but what an input method is still composing. */
  readonly composed: TaskText;
  /** What the task had when that began, or what has been saved from it since, as the app went to the background. */
  readonly saved: TaskText;
  readonly focused?: keyof TaskText;
};

/** `file` with the tasks added on this device since, and not taken away again. */
const withAddedHere = (file: TasksFile, now: TasksShown): TasksFile => {
  const listed = new Set(file.tasks.map(({ id }) => id));
  const there = new Set(now.file.tasks.map(({ id }) => id));
  const added = now.added.filter(({ id }) => !listed.has(id) && there.has(id));
  return added.length === 0 ? file : { ...file, tasks: [...file.tasks, ...added] };
};

/** What `typed` makes of `task`: a blank title leaves it the one it had. */
const cleaned = (typed: TaskText, task: Task): TaskText => ({
  // One line: a pasted line break is a space.
  title: typed.title === task.title ? task.title : (cleanTitle(typed.title) ?? task.title),
  description: cleanDescription(typed.description),
});

/**
 * Editing tasks where they are listed: in the row, or in the phone layout in the
 * task's Bottom Sheet. While one is edited the page lists what
 * it did when that began (`listed`): a change from another device, or
 * midnight, could move the row to another group or take it away, and what is
 * typed, an input method's composition even, would go with it. It shows once
 * the editing ends, which anything else done on the page does first. Only a
 * task added here meanwhile, with Quick Add, shows at once: it is a row more,
 * and moves none. What is typed is kept here, so that it goes on in the other
 * layout's boxes as the window crosses 720px.
 */
export const useTaskEditing = (
  store: TaskStore,
  now: TasksShown,
  today: Day,
): {
  readonly editing: TaskEditing;
  readonly listed: Listed;
  /** The task being edited, as it was when that began. */
  readonly task: Task | undefined;
} => {
  const [edited, setEdited] = useState<{ readonly task: Task; readonly listed: Listed }>();
  /** The task whose title takes the focus back, and the box that does if its row is gone. */
  const refocus = useRef<{ readonly id: string; readonly beside: Element | undefined }>(undefined);
  /** What is typed so far. Not state: the page need not be drawn again for each letter. */
  const draft = useRef<Draft>(undefined);

  /** What was typed in tasks closed while it could not be kept, by their IDs. */
  const unkept = useRef(new Map<string, Partial<TaskText>>());

  // Once the title is back in the row, wherever that is by now.
  useLayoutEffect(() => {
    if (refocus.current === undefined || edited !== undefined) return;
    const { id, beside } = refocus.current;
    refocus.current = undefined;
    const title = document.getElementById(taskTitleId(id));
    // Gone: another device deleted it, say, or finished it.
    if (title === null) focusOnTasks(beside);
    else focusOnPage(title);
  });

  /** What of `typed` is not in the task yet. */
  const unsavedOf = (typed: TaskText, { task, saved }: Draft): Partial<TaskText> => {
    const text = cleaned(typed, task);
    // Against what it began with: another device may have changed the task since.
    return {
      ...(text.title === saved.title ? {} : { title: text.title }),
      ...(text.description === saved.description ? {} : { description: text.description }),
    };
  };
  /** Has the task be as `typed`, in one change; true when there is nothing to change. */
  const keep = (typed: TaskText): boolean => {
    if (draft.current === undefined) return true;
    const { task } = draft.current;
    const edit = unsavedOf(typed, draft.current);
    if (Object.keys(edit).length === 0) return true;
    if (!store.change(task.id, edit)) return false;
    draft.current = { ...draft.current, saved: cleaned(typed, task) };
    return true;
  };
  const keepTyped = () => draft.current === undefined || keep(draft.current.typed);

  // What is typed stays in its box; a word half composed is not in the title until it is whole.
  // Returns whether there was anything to save.
  const keepSoFar = (): boolean => {
    if (draft.current === undefined) return false;
    const { composed, saved } = draft.current;
    const kept = keep(composed);
    void store.flush();
    return !kept || draft.current.saved !== saved;
  };
  // In the background the app may be killed with no more said.
  const onVisibilityChange = useEffectEvent(() => {
    if (document.visibilityState === "hidden") keepSoFar();
  });
  // Reloaded or closed: the browser asks first, as for a change on its way to the file (`useSaveOnLeaving`).
  const onBeforeUnload = useEffectEvent((event: BeforeUnloadEvent) => {
    if (keepSoFar()) event.preventDefault();
  });
  useEffect(() => {
    const onChange = () => onVisibilityChange();
    const onUnload = (event: BeforeUnloadEvent) => onBeforeUnload(event);
    document.addEventListener("visibilitychange", onChange);
    window.addEventListener("beforeunload", onUnload);
    return () => {
      document.removeEventListener("visibilitychange", onChange);
      window.removeEventListener("beforeunload", onUnload);
    };
  }, []);

  // The page put away with a task half edited, by the system's back, say: that is leaving it.
  const keepNow = useRef(keepTyped);
  useLayoutEffect(() => {
    keepNow.current = keepTyped;
  });
  useLayoutEffect(() => () => void keepNow.current(), []);

  const isTyped = () => {
    if (draft.current === undefined) return false;
    const { task, typed } = draft.current;
    return typed.title !== task.title || typed.description !== task.description;
  };

  // A sheet nothing was typed in only closes as the window gets wide.
  const phone = usePhoneLayout();
  const closeUntyped = useEffectEvent(() => {
    if (draft.current === undefined || isTyped()) return;
    keepNow.current();
    draft.current = undefined;
    setEdited(undefined);
  });
  useLayoutEffect(() => {
    if (!phone) closeUntyped();
  }, [phone]);

  const end = ({ id }: Task, focusBack: boolean) => {
    if (draft.current !== undefined && !keepTyped()) {
      unkept.current.set(id, unsavedOf(draft.current.typed, draft.current));
    }
    draft.current = undefined;
    if (focusBack) refocus.current = { id, beside: boxBeside(id) };
    setEdited(undefined);
  };

  return {
    listed:
      edited === undefined
        ? { file: now.file, today }
        : { ...edited.listed, file: withAddedHere(edited.listed.file, now) },
    task: edited?.task,
    editing: {
      taskId: edited?.task.id,
      start: (task) => {
        if (!keepTyped()) return;
        const { title, description } = task;
        const text = { title, description };
        const typed = { ...text, ...unkept.current.get(task.id) };
        unkept.current.delete(task.id);
        draft.current = { task, typed, composed: typed, saved: text };
        setEdited({ task, listed: { file: store.getSnapshot().file, today } });
      },
      typed: () => draft.current?.typed,
      isTyped,
      onType: (typed, composing = false) => {
        if (draft.current === undefined) return;
        draft.current = {
          ...draft.current,
          typed: { ...draft.current.typed, ...typed },
          composed: composing ? draft.current.composed : { ...draft.current.composed, ...typed },
        };
        // The composition may end only once the app is in the background.
        if (!composing && document.visibilityState === "hidden") keepSoFar();
      },
      lastFocused: () => draft.current?.focused,
      onFocus: (focused) => {
        if (draft.current !== undefined) draft.current = { ...draft.current, focused };
      },
      keepTyped,
      letGo: () => {
        if (draft.current === undefined) return;
        const { task, typed, saved } = draft.current;
        // Unless another device has given it one more since.
        const current = store.getSnapshot().file.tasks.find(({ id }) => id === task.id);
        const title = current?.title === saved.title ? task.title : saved.title;
        const text = { title, description: typed.description };
        draft.current = { ...draft.current, typed: text, composed: text };
        keep(text);
      },
      end,
      finish: () => {
        if (draft.current === undefined) return true;
        const { task } = draft.current;
        if (!keepTyped()) return false;
        flushSync(() => end(task, false));
        return true;
      },
    },
  };
};
