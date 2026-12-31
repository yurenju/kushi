import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  cleanDescription,
  cleanTitle,
  type Day,
  nameTypedIn,
  reapplyTasks,
  type Task,
  type TasksFile,
} from "@kushi/core/core/tasks/index.ts";
import type { MovePlan } from "@kushi/core/editor/core/index.ts";
import type { TasksShown } from "@kushi/core/workflows/tasks/saved-tasks.ts";
import { usePaneInUse } from "../panes/panes.tsx";
import { focusOnPage } from "../shell/page-focus.ts";
import { inPhoneLayout, usePhoneLayout } from "../shell/phone-layout.ts";
import {
  draftAfterMove,
  type HalfEditedTask,
  type TaskField,
  type TaskText,
  type TypedText,
} from "./half-edited.ts";
import { besideRow, focusOnTasks, rowIdOf, type TaskPlace } from "./task-focus.ts";
import { taskTitleId } from "./task-title.tsx";
import type { TaskStore } from "./task-store.ts";

/** Editing the tasks where they are listed: their titles and their descriptions (說明). */
export type TaskEditing = {
  /** The ID of the task being edited, if any; one at a time. */
  readonly taskId: string | undefined;
  /**
   * The ID of the task whose row in a list is open, if any: the one edited,
   * or the one the edited subtask is in the row of. It stays open once a
   * subtask is no longer edited, with none edited.
   */
  readonly openId: string | undefined;
  /**
   * Begins with `task`, as it is now, unless what is typed in another cannot be kept. For
   * a subtask in the row of the task `within`, that one stays open. `field`
   * has the focus first, the title when left out.
   */
  readonly start: (task: Task, within?: string, field?: keyof TaskText) => void;
  /** Lets the page the window crossing 720px goes on to have what is typed, and ends the editing here. */
  readonly handOver: () => void;
  /** What is typed so far, for the boxes that show it; undefined while none is edited. */
  readonly typed: () => TypedText | undefined;
  /** The title of the task edited, as it was when that began: in the other layout, it may be, and saved from since. */
  readonly titleBefore: () => string | undefined;
  /** Tells what is typed; `composing` while the end of it is an input method's, half composed. */
  readonly onType: (typed: Partial<TypedText>, composing?: boolean) => void;
  /** Which of them last had the focus, for the other layout to give it to; undefined for none. */
  readonly lastFocused: () => TaskField | undefined;
  readonly onFocus: (field: TaskField) => void;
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
   * Editing is over, at the row of `task`. What could not be kept, the tasks being off, is typed
   * again when the task is next opened. `refocus` when it was by a key, so the focus goes back to the title.
   * The open row closes too, but for the one of the task `within`.
   */
  readonly end: (task: Task, refocus: boolean, within?: string) => void;
  /**
   * Keeps what is typed and ends the editing, the page drawn anew at once:
   * before anything else is done. False when it could not be kept. The open
   * row closes too, but for the one of the task `within`.
   */
  readonly finish: (within?: string) => boolean;
  /**
   * `finish`, before something is done to `task`. Done to a subtask in the
   * row of the task `within` while another there is edited, that goes on, with
   * what is typed kept.
   */
  readonly finishFor: (task: Task, within: string | undefined) => boolean;
};

/** What tasks are listed from. */
type Listed = { readonly file: TasksFile; readonly today: Day };

/**
 * `file` with what was added and changed on this device since `then`, and
 * not taken away again, but the task `edited`: its row stays as it was.
 */
const withChangedHere = (
  file: TasksFile,
  then: TasksShown["changedHere"],
  now: TasksShown,
  edited: Task,
): TasksFile => {
  const there = new Set(now.file.tasks.map(({ id }) => id));
  const changed = [...now.changedHere.values()].filter(
    (task) => task.id !== edited.id && then.get(task.id) !== task && there.has(task.id),
  );
  return changed.length === 0 ? file : reapplyTasks(file, changed);
};

/** What `typed` makes of `task`: a blank title leaves it the one it had. */
const cleaned = (typed: TaskText, task: Task): TaskText => ({
  // One line: a pasted line break is a space.
  title: typed.title === task.title ? task.title : (cleanTitle(typed.title) ?? task.title),
  description: cleanDescription(typed.description),
});

/**
 * Editing tasks where they are listed, in the row, or on the page a task has
 * of its own in the phone layout. While one is edited the page lists what
 * it did when that began (`listed`): a change from another device, or
 * midnight, could move the row to another group or take it away, and what is
 * typed, an input method's composition even, would go with it. It shows once
 * the editing ends, which anything else done on the page does first. Only what
 * is done here meanwhile shows at once: a task added with Quick Add, a subtask
 * added to the task or finished under it. What is typed is kept here, so that it goes on in the other
 * layout's boxes as the window crosses 720px.
 */
export const useTaskEditing = (
  store: TaskStore,
  now: TasksShown,
  today: Day,
  place: TaskPlace,
): {
  readonly editing: TaskEditing;
  readonly listed: Listed;
} => {
  const [edited, setEdited] = useState<{
    readonly task: Task;
    readonly listed: Listed;
    /** What had been changed on this device by then. */
    readonly changedHere: TasksShown["changedHere"];
  }>();
  const [openId, setOpenId] = useState<string>();
  /** The row whose title takes the focus back, and the boxes that do if it is gone. */
  const refocus = useRef<{ readonly rowId: string; readonly beside: readonly Element[] }>(
    undefined,
  );
  /** What is typed so far. Not state: the page need not be drawn again for each letter. */
  const draft = useRef<HalfEditedTask>(undefined);

  // Once the title is back in the row, wherever that is by now.
  useLayoutEffect(() => {
    if (refocus.current === undefined || edited !== undefined) return;
    const { rowId, beside } = refocus.current;
    refocus.current = undefined;
    const title = document.getElementById(taskTitleId(rowId));
    // Gone: another device deleted it, say, or finished it.
    if (title === null) focusOnTasks(beside);
    else focusOnPage(title);
  });

  /** What of `typed` is not in the task yet. */
  const unsavedOf = (typed: TaskText, { task, saved }: HalfEditedTask): Partial<TaskText> => {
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

  // A file moved: what is typed links to it where it is now, and is no change for that alone.
  useLayoutEffect(
    () =>
      store.onMoved((plan: MovePlan) => {
        if (draft.current !== undefined) draft.current = draftAfterMove(plan, draft.current);
      }),
    [store],
  );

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

  /** Keeps what is typed; what could not be, the tasks being off, is typed again when the task is next edited. */
  const keepOrLeave = () => {
    if (draft.current === undefined || keepTyped()) return;
    store.halfEdited.leave(draft.current.task.id, unsavedOf(draft.current.typed, draft.current));
  };

  /** On another device, meanwhile: no page goes on with it. */
  const isDeleted = () =>
    !store
      .getSnapshot()
      .file.tasks.some((one) => one.id === draft.current?.task.id && !one.deleted);

  const phone = usePhoneLayout();
  /** The page is put away. */
  const left = useRef(false);
  // With a task half edited, by the system's back, say: that is leaving it. As
  // the window crosses 720px, the page in its place goes on with it.
  const putAway = useRef(() => {});
  const keepNow = useRef(keepTyped);
  useLayoutEffect(() => {
    keepNow.current = keepTyped;
    putAway.current = () => {
      if (draft.current === undefined) return;
      if (inPhoneLayout() === phone || isDeleted()) keepOrLeave();
      else store.halfEdited.handOver(draft);
    };
  });
  useLayoutEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      putAway.current();
    };
  }, []);
  useEffect(() => {
    const keepIt = () => void keepNow.current();
    store.typing.add(keepIt);
    return () => void store.typing.delete(keepIt);
  }, [store]);

  /** Whether anything typed is other than it was, or a new subtask of it is half typed. */
  const isTyped = () => {
    if (draft.current === undefined) return false;
    const { task, typed } = draft.current;
    return (
      typed.title !== task.title ||
      // Its name cleared, say, which leaves the title as it was.
      (typed.name !== undefined && typed.name.text !== nameTypedIn(task.title, task.title).text) ||
      typed.description !== task.description ||
      (store.newSubtasks.get(task.id) ?? "").trim() !== ""
    );
  };

  // A main note's title nothing was typed in is a title again as the window gets wide.
  const closeUntyped = useEffectEvent(() => {
    if (draft.current === undefined || isTyped()) return;
    keepNow.current();
    draft.current = undefined;
    setEdited(undefined);
    setOpenId(undefined);
  });
  useLayoutEffect(() => {
    if (!phone) closeUntyped();
  }, [phone]);

  const end = ({ id }: Task, focusBack: boolean, within?: string) => {
    keepOrLeave();
    draft.current = undefined;
    const rowId = rowIdOf(place, id, within);
    if (focusBack) refocus.current = { rowId, beside: besideRow(rowId) };
    setEdited(undefined);
    setOpenId(within);
  };
  // A task is open in one pane (窗格) at a time: a command goes to another with
  // nothing pressed there, which would have it leave (`useLeaving`).
  const inUse = usePaneInUse();
  const leavePane = useEffectEvent(() => {
    const task = draft.current?.task;
    if (task === undefined) setOpenId(undefined);
    else end(task, false);
  });
  useLayoutEffect(() => {
    if (!inUse) leavePane();
  }, [inUse]);
  const finish = (within?: string) => {
    if (!keepTyped()) return false;
    const task = draft.current?.task;
    if (task !== undefined) flushSync(() => end(task, false, within));
    else if (openId !== within) flushSync(() => setOpenId(within));
    return true;
  };

  // The same until a task or the day changes: all that is worked out of it is kept with it.
  const listed = useMemo(
    () =>
      edited === undefined
        ? { file: now.file, today }
        : {
            ...edited.listed,
            file: withChangedHere(edited.listed.file, edited.changedHere, now, edited.task),
          },
    [edited, now, today],
  );

  return {
    listed,
    editing: {
      taskId: edited?.task.id,
      openId,
      start: ({ id }, within, field) => {
        // Begun already: what is typed goes on, not kept yet.
        if (draft.current?.task.id === id) {
          if (field !== undefined) draft.current = { ...draft.current, focused: field };
          setOpenId(within ?? id);
          return;
        }
        if (!keepTyped()) return;
        const { file, changedHere } = store.getSnapshot();
        // Not as it is listed: while one is edited, that is what it was when that began.
        const task = file.tasks.find((one) => one.id === id && !one.deleted);
        if (task === undefined) {
          draft.current = undefined;
          setEdited(undefined);
          setOpenId(within);
          return;
        }
        const { title, description } = task;
        const text = { title, description };
        const { unsaved, draft: handed } = store.halfEdited.take(id);
        const typed = { ...text, ...unsaved };
        draft.current = handed ?? { task, typed, composed: typed, saved: text };
        if (field !== undefined) draft.current = { ...draft.current, focused: field };
        setEdited({ task, listed: { file, today }, changedHere });
        setOpenId(within ?? id);
      },
      handOver: () => {
        // Nothing typed, there is nothing to go on with: the task is only shown there.
        if (isTyped() && !isDeleted()) store.halfEdited.handOver({ current: draft.current });
        else keepOrLeave();
        draft.current = undefined;
        setEdited(undefined);
        setOpenId(undefined);
      },
      typed: () => draft.current?.typed,
      titleBefore: () => draft.current?.task.title,
      onType: (typed, composing = false) => {
        if (draft.current === undefined) return;
        draft.current = {
          ...draft.current,
          typed: { ...draft.current.typed, ...typed },
          composed: composing ? draft.current.composed : { ...draft.current.composed, ...typed },
        };
        // The composition may end only once the app is in the background, or the page is put away.
        if (!composing && document.visibilityState === "hidden") keepSoFar();
        else if (left.current) putAway.current();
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
      finish,
      finishFor: (task, within) =>
        within !== undefined && draft.current?.task.id !== task.id ? keepTyped() : finish(within),
    },
  };
};
