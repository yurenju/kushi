/** The task lines (任務行) of the note in an editor, and the tasks they are linked to (#500). */
import { type Clock, type NoteMerger } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  dayLabel,
  localDay,
  openBelow,
  type Task,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import {
  alignTaskLines,
  checkboxOf,
  knowing,
  type Matched,
  matchedIn,
  mergeByTasks,
  taskIdOfLine,
  type TaskLine,
  taskLinesOf,
} from "@kushi/core/editor/core/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { mayHaveTaskLines } from "@kushi/core/sync/index.ts";
import type { AlignTaskLines, EditorView, NoteTasks, TaskTag } from "../../editor/view/index.ts";
import type { Notices } from "../notice/notices.ts";
import { dismissDeleted, removeTask, type Removal, sayDeleted } from "./delete-task.ts";
import type { MatchedRecords } from "./matched-records.ts";
import type { MovingTask } from "./move-task.tsx";
import { askingBelow, type StatusQuestion } from "./status-question.tsx";
import type { EditOf, TaskStore } from "./task-store.ts";
import { watchToday } from "./use-today.ts";

/** A line of the note open for the choice of what becomes of it as a task (`LineTaskMenu`). */
export type LineTaskChoice = {
  /** What is drawn after the line, which the choice is opened from. */
  readonly tag: HTMLElement;
  readonly byPointer: boolean;
  readonly title: string;
  readonly status: TaskStatus;
  /** The task the line is linked to; undefined for a checkbox. */
  readonly task: Task | undefined;
  /** Puts the task on `day`, or on none; a checkbox becomes a task first. */
  readonly onChoose: (day: Day | null) => void;
  /** 變回勾選框: the task is deleted, and those below it, the line's text stays. */
  readonly onUnlink: () => void;
  /** 移到…底下: asks what the task is to go under. */
  readonly onMove: () => void;
};

/** The tasks of one note, for the editor on it. */
export type TasksOfNote = {
  /** For the editor's options. */
  readonly forEditor: NoteTasks;
  /** Keeps the task lines of `view` and their tasks the same, and what it shows of the tasks up to date. */
  readonly follow: (view: EditorView) => Following;
  /** The note's file, at `path`, holds `text`: read from it, or written to it, the editor open or not. */
  readonly noteSaved: (path: NotePath, text: string) => void;
  /** The note at `path` changed outside Kushi, and what was here went to `copy`. */
  readonly keptInCopy: (path: NotePath, copy: NotePath) => void;
  /** Merges the note with a change made elsewhere, where one of the two changed only its task lines. */
  readonly merge: NoteMerger;
};

/** An editor whose task lines and tasks are kept the same (`TasksOfNote.follow`). */
export type Following = {
  /** Has the title still being typed count too, for when nothing more is typed: the note is closing. */
  readonly settle: () => void;
  readonly stop: () => void;
};

const tagFor = ({ day, status }: Task, today: Day): TaskTag => {
  if (day === null) return { text: "沒排日期" };
  const text = dayLabel(day, today, status);
  if (status !== "open" || day > today) return { text };
  return { text, tone: day === today ? "today" : "overdue" };
};

export const createTasksOfNote = (options: {
  readonly store: TaskStore;
  readonly records: MatchedRecords;
  readonly clock: Clock;
  /** Opens the choice for a line, or closes it: its line is gone. */
  readonly openChoice: (choice: LineTaskChoice | undefined) => void;
  /** Asks what becomes of the tasks below one that is finished (`useStatusQuestion`). */
  readonly ask: (question: StatusQuestion) => void;
  /** Asks what a task is to go under (`useMoveTask`). */
  readonly move: (task: MovingTask) => void;
  readonly notices: Notices;
}): TasksOfNote => {
  const { store, records, clock, openChoice, ask, move, notices } = options;
  let view: EditorView | undefined;
  /** The tag the choice was last opened from. */
  let chosenFrom: HTMLElement | undefined;
  /** What the lines and their tasks last both said. */
  let matched: Matched = new Map();
  /** Whether the tasks are as the vault has them now: until then a line may be ahead of them. */
  let ready = false;
  /** What the note's file was last known to hold, not told to `records` until `ready`. */
  let inFile: { readonly path: NotePath; readonly text: string } | undefined;

  /** What was deleted as a line was linked to its task no more, by the task's ID, for undo to bring back. */
  const removals = new Map<string, Removal>();

  /** The task `id`, unless it is deleted or not there. */
  const taskOf = (id: string | undefined): Task | undefined =>
    id === undefined
      ? undefined
      : store.getSnapshot().file.tasks.find((task) => task.id === id && !task.deleted);

  /** Makes the checkbox on `line` a task on `day`: the one its ID names, deleted before, or a new one. */
  const makeTask = (on: EditorView, line: number, day: Day | null) => {
    const { note } = on.state();
    const checkbox = checkboxOf(note, line);
    if (checkbox === undefined) return;
    const { title, status } = checkbox;
    const id = taskIdOfLine(note, line);
    if (id !== undefined && store.getSnapshot().file.tasks.some((task) => task.id === id)) {
      // A step to undo, though the line has the ID already.
      if (store.change(id, { deleted: false, title, status, day })) on.linkTask(line, id);
      return;
    }
    const made = store.add(title, day, { status });
    if (made !== undefined) on.linkTask(line, made);
  };

  /** Deletes the task `id` and those below it, a line being linked to it no more. */
  const remove = (id: string): Removal | undefined => {
    const removal = removeTask(store, id);
    if (removal === undefined) removals.delete(id);
    else removals.set(id, removal);
    return removal;
  };

  /** Links the line of the task `id` to it again, `line` when it was unlinked, unless something else was made of it. */
  const linkAgain = (on: EditorView, line: number, title: string, id: string) => {
    const { note } = on.state();
    const same = [...note.lines.keys()].filter(
      (at) => taskIdOfLine(note, at) === undefined && checkboxOf(note, at)?.title === title,
    );
    const its = same.includes(line) ? line : same.length === 1 ? same[0] : undefined;
    if (its !== undefined) on.linkTask(its, id);
  };

  /**
   * An edit has `lines` say that their tasks are finished: `make` makes it
   * once there is an answer for each that has others below it to do. Closed
   * with none, nothing is changed, in the note or the tasks.
   */
  const finishing = (lines: readonly TaskLine[], make: () => boolean): boolean => {
    if (store.getSnapshot().off !== undefined) return false;
    const changing = lines.filter(({ id, status }) => {
      const task = taskOf(id);
      return task !== undefined && task.status !== status;
    });
    /** Goes on with the first of `left`, `below` being the edits the answers so far come to. */
    const askNext = ([line, ...left]: readonly TaskLine[], below: readonly EditOf[]) => {
      if (line === undefined) {
        // The tasks of the lines follow them.
        const own = changing.map(({ id, status }) => ({ id, edit: { status } }));
        store.changeAll(make() ? below : [...own, ...below]);
        return;
      }
      askingBelow({ store, ask }, taskOf(line.id) ?? line, line.status, (more) =>
        askNext(left, [...below, ...more]),
      );
    };
    if (!changing.some(({ id }) => openBelow(store.getSnapshot().file, id).length > 0))
      return false;
    askNext(changing, []);
    return true;
  };

  return {
    forEditor: {
      tagOf: (id) => {
        const task = taskOf(id);
        return task === undefined ? undefined : tagFor(task, localDay(clock.now()));
      },
      choose: (line, tag, byPointer) => {
        const on = view;
        const checkbox = on === undefined ? undefined : checkboxOf(on.state().note, line);
        if (on === undefined || checkbox === undefined) return;
        const task = taskOf(taskIdOfLine(on.state().note, line));
        chosenFrom = tag;
        // A checkbox just written: the tasks may not have been read yet.
        if (store.getSnapshot().off?._tag === "NotRead") void store.read();
        openChoice({
          tag,
          byPointer,
          ...checkbox,
          task,
          onChoose: (day) => {
            const now = on.lineOfTaskTag(tag);
            if (now === undefined) return;
            if (task === undefined) makeTask(on, now, day);
            else store.change(task.id, { day });
          },
          onMove: () => {
            if (task !== undefined) move(task);
          },
          onUnlink: () => {
            const now = on.lineOfTaskTag(tag);
            if (now === undefined || task === undefined) return;
            const removal = remove(task.id);
            if (removal === undefined) return;
            on.linkTask(now, undefined);
            sayDeleted(notices, removal, () => {
              if (view === on) linkAgain(on, now, checkbox.title, task.id);
            });
          },
        });
      },
      finishing,
      linkMoved: (id, linked) => {
        if (linked) {
          const removal = removals.get(id);
          if (removal === undefined) store.change(id, { deleted: false });
          else if (removal.undo()) dismissDeleted(notices, id);
          return;
        }
        const removal = remove(id);
        // Alone, it goes and comes with the line, which is seen.
        if (removal !== undefined && removal.below > 0) sayDeleted(notices, removal, () => {});
      },
    },
    follow: (followed) => {
      view = followed;
      matched = new Map();
      ready = false;
      let aligning = false;
      let stopped = false;

      const alignWith =
        (withTyped: boolean): AlignTaskLines =>
        (note, typing) => {
          const { file, off } = store.getSnapshot();
          const lines = taskLinesOf(note);
          if (stopped || aligning || off !== undefined || lines.length === 0) return [];
          const aligned = alignTaskLines(lines, file, matched, withTyped ? new Set() : typing);
          matched = aligned.matched;
          // Each edit tells this editor too, which is about to be told by the lines.
          aligning = true;
          for (const { id, edit } of aligned.edits) store.change(id, edit);
          aligning = false;
          if (aligned.edits.length > 0) matched = knowing(matched, store.getSnapshot().file);
          return aligned.lines;
        };
      const align = () => {
        if (ready) followed.alignTaskLines(alignWith(false));
      };
      const settle = () => {
        if (ready) followed.alignTaskLines(alignWith(true));
      };
      const getReady = () => {
        ready = true;
        align();
        if (inFile !== undefined) records.noteSaved(inFile.path, inFile.text);
      };
      const readTasks = async () => {
        const asOpened = inFile?.text;
        const [known] = await Promise.all([
          inFile === undefined ? undefined : records.of(inFile.path, inFile.text),
          store.read(),
        ]);
        if (stopped) return;
        // What the lines said as the note was opened tells what was typed in them since.
        const { file, off } = store.getSnapshot();
        matched =
          asOpened === undefined || off !== undefined
            ? (known ?? matched)
            : matchedIn(asOpened, file, known ?? matched).matched;
        getReady();
      };

      const hasTaskLines = () => taskLinesOf(followed.state().note).length > 0;
      const { note } = followed.state();
      const notRead = () => store.getSnapshot().off?._tag === "NotRead";
      const hasCheckbox = note.lines.some((_, line) => checkboxOf(note, line) !== undefined);
      // Most notes have nothing to do with tasks: opening one is one read.
      if (hasTaskLines() || (notRead() && hasCheckbox)) void readTasks();
      else getReady();
      const closeIfGone = () => {
        if (chosenFrom === undefined || chosenFrom.isConnected) return;
        chosenFrom = undefined;
        openChoice(undefined);
      };
      const onHidden = () => {
        if (document.visibilityState === "hidden") settle();
      };
      // Before what writes everything then, which hears of it on the document too.
      document.addEventListener("visibilitychange", onHidden, { capture: true });
      const stops = [
        () => document.removeEventListener("visibilitychange", onHidden, { capture: true }),
        store.subscribe(() => {
          followed.refreshTaskTags();
          align();
        }),
        watchToday(clock, followed.refreshTaskTags),
        followed.onTextChange(() => {
          closeIfGone();
          // A task line pasted where there was none.
          if (ready && notRead() && hasTaskLines()) void store.read();
          align();
        }),
        followed.onLineLeft(align),
      ];
      return {
        settle,
        stop: () => {
          stopped = true;
          for (const stop of stops) stop();
          view = undefined;
          if (chosenFrom !== undefined) openChoice(undefined);
          chosenFrom = undefined;
        },
      };
    },
    noteSaved: (path, text) => {
      inFile = { path, text };
      if (ready) records.noteSaved(path, text);
    },
    keptInCopy: records.keptInCopy,
    merge: async ({ outside, text, base }) => {
      if (!mayHaveTaskLines(outside + text)) return undefined;
      // The other device's tasks tell what its text has of them.
      await store.read();
      const { file, off } = store.getSnapshot();
      if (off !== undefined) return undefined;
      return mergeByTasks(outside, text, file, base);
    },
  };
};
