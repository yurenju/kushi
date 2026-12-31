/** The task lines (任務行) of the note in an editor, and the tasks they are linked to (#500). */
import { type Clock, type NoteMerger } from "@kushi/core/core/saving/index.ts";
import {
  type Day,
  localDay,
  openBelow,
  type Task,
  type TaskStatus,
} from "@kushi/core/core/tasks/index.ts";
import {
  alignTaskLines,
  type AlignTaskLines,
  checkboxOf,
  knowing,
  type Matched,
  matchedIn,
  mergeByTasks,
  type NoteContent,
  taskIdOfLine,
  type TaskLine,
  type TaskLineChange,
  taskLinesOf,
} from "@kushi/core/editor/core/index.ts";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { mayHaveTaskLines } from "@kushi/core/sync/index.ts";
import { askingBelow, type StatusQuestion } from "@kushi/core/workflows/tasks/asking-below.ts";
import { type Removal, removeTask } from "@kushi/core/workflows/tasks/remove-task.ts";
import type { EditOf } from "@kushi/core/workflows/tasks/saved-tasks.ts";
import type { EditorView, NoteTasks, TaskTag } from "../../editor/view/index.ts";
import type { Notices } from "../notice/notices.ts";
import { dismissDeleted, sayDeleted } from "./delete-task.ts";
import type { MatchedRecords } from "./matched-records.ts";
import type { MovingTask } from "./move-task.tsx";
import { taskNoticesIn } from "./task-notices.ts";
import type { TaskStore } from "./task-store.ts";
import { watchToday } from "./use-today.ts";
import { dayLabel } from "../days/day-text.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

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

/** Where what is asked about the tasks of a note's lines shows: in the pane (窗格) it was asked in. */
export type TaskQuestions = {
  /** Opens the choice for a line, or closes it: its line is gone. */
  readonly openChoice: (choice: LineTaskChoice | undefined) => void;
  /** Asks what becomes of the tasks below one that is finished (`useStatusQuestion`). */
  readonly ask: (question: StatusQuestion) => void;
  /** Asks what a task is to go under (`useMoveTask`). */
  readonly move: (task: MovingTask) => void;
};

/** The tasks of one note, for the note open and the editors on it, one in each pane that shows it. */
export type TasksOfNote = {
  /** For one more editor, which asks through `questions`. */
  readonly showIn: (questions: TaskQuestions) => TasksInEditor;
  /** Keeps the task lines of `content` and their tasks the same. */
  readonly follow: (content: NoteContent) => Following;
  /** The note's file, at `path`, holds `text`: read from it, or written to it, the editor open or not. */
  readonly noteSaved: (path: NotePath, text: string) => void;
  /** The note at `path` changed outside Kushi, and what was here went to `copy`. */
  readonly keptInCopy: (path: NotePath, copy: NotePath) => void;
  /** Merges the note with a change made elsewhere, where one of the two changed only its task lines. */
  readonly merge: NoteMerger;
};

/** The tasks of a note in one editor on it (`TasksOfNote.showIn`). */
export type TasksInEditor = {
  /** For the editor's options. */
  readonly forEditor: NoteTasks;
  /** Keeps what `view` shows of the tasks up to date. Returns a function that stops it, once the view is gone. */
  readonly follow: (view: EditorView) => () => void;
};

/** A note whose task lines and tasks are kept the same (`TasksOfNote.follow`). */
export type Following = {
  /** Has the title still being typed count too, for when nothing more is typed: the note is closing. */
  readonly settle: () => void;
  readonly stop: () => void;
};

const tagFor = ({ day, status }: Task, today: Day): TaskTag => {
  if (day === null) return { text: t(tasksMessages.undatedTag) };
  const text = dayLabel(day, today, status);
  if (status !== "open" || day > today) return { text };
  return { text, tone: day === today ? "today" : "overdue" };
};

export const createTasksOfNote = (options: {
  readonly store: TaskStore;
  readonly records: MatchedRecords;
  readonly clock: Clock;
  readonly notices: Notices;
}): TasksOfNote => {
  const { store, records, clock, notices } = options;
  /** The text followed now; undefined while none is. */
  let content: NoteContent | undefined;
  /** Closes the choice of each editor whose line is gone. */
  const closingGone = new Set<() => void>();
  /** Has the lines and their tasks say the same, as far as they can now. */
  let alignNow: () => void = () => undefined;
  /** What the lines and their tasks last both said. */
  let matched: Matched = new Map();
  /** Whether the tasks are as the vault has them now: until then a line may be ahead of them. */
  let ready = false;
  /** The tasks whose lines were finished here before that, with where: asked about there then. */
  let finishedEarly = new Map<string, TaskQuestions["ask"]>();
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
  const makeTask = (on: NoteContent, line: number, day: Day | null) => {
    const note = on.note();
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

  /** Deletes the task `id` and those below it, its line being linked to it no more. */
  const remove = (id: string): Removal | undefined => {
    const removal = removeTask(store, taskNoticesIn(notices), id);
    // Nothing deleted, nothing for undo to bring back.
    if (removal === undefined) removals.delete(id);
    else removals.set(id, removal);
    return removal;
  };

  /** Says so, `line` having been the task's; 復原 links it again. */
  const sayRemoved = (removal: Removal, line: number) => {
    const note = content?.note();
    const title = note === undefined ? undefined : checkboxOf(note, line)?.title;
    sayDeleted(notices, removal, () => linkAgain(line, title, removal.task.id));
  };

  /** Links the line of the task `id` to it again, `line` when it was unlinked, unless something else was made of it. */
  const linkAgain = (line: number, title: string | undefined, id: string) => {
    const on = content;
    if (on === undefined || title === undefined) return;
    const note = on.note();
    // Made a task again and undone, it kept the ID.
    if (note.lines.some((_, at) => taskIdOfLine(note, at) === id)) return;
    const same = [...note.lines.keys()].filter(
      (at) => taskIdOfLine(note, at) === undefined && checkboxOf(note, at)?.title === title,
    );
    const its = same.includes(line) ? line : same.length === 1 ? same[0] : undefined;
    if (its !== undefined) on.linkTask(its, id);
  };

  /**
   * An edit has `lines` say that their tasks are finished. Those with others
   * below them to do that the edit does not finish too are asked about, one
   * after the other, and go on saying what their tasks do: they are finished
   * together once each has its answer. One closed without, none is.
   */
  const finishing = (
    lines: readonly TaskLine[],
    ask: TaskQuestions["ask"],
  ): readonly TaskLineChange[] => {
    if (!ready) {
      for (const { id } of lines) finishedEarly.set(id, ask);
      return [];
    }
    const { file, off } = store.getSnapshot();
    if (off !== undefined) return [];
    /** By task, as the first of its lines says. */
    const finished = new Map<string, { readonly task: Task; readonly status: TaskStatus }>();
    for (const { id, status } of lines) {
      const task = taskOf(id);
      // A line that never matched its task follows it (`alignTaskLines`).
      if (task === undefined || task.status === status || !matched.has(id)) continue;
      if (!finished.has(id)) finished.set(id, { task, status });
    }
    const asked = new Map(
      [...finished].filter(([id]) => openBelow(file, id).some((one) => !finished.has(one.id))),
    );
    if (asked.size === 0) return [];
    /** Goes on with the first of `left`, `below` being the edits the answers so far come to. */
    const askNext = (
      [next, ...left]: readonly { readonly task: Task; readonly status: TaskStatus }[],
      below: readonly EditOf[],
    ) => {
      if (next === undefined) {
        const statuses = new Map([...asked].map(([id, { status }]) => [id, status]));
        // Their lines first, as a step to undo; the tasks are left as the lines made them.
        content?.setTaskStatuses(statuses);
        store.changeAll([
          ...[...statuses].map(([id, status]) => ({ id, edit: { status } })),
          ...below,
        ]);
        return;
      }
      askingBelow(
        { store, ask },
        next.task,
        next.status,
        (more) => askNext(left, [...below, ...more]),
        new Set([...finished.keys(), ...below.map(({ id }) => id)]),
      );
    };
    askNext([...asked.values()], []);
    return lines.flatMap(({ id, line }) => {
      const held = asked.get(id);
      return held === undefined ? [] : [{ line, status: held.task.status }];
    });
  };

  const linkMoved: NoteTasks["linkMoved"] = (id, linked, line) => {
    if (linked) {
      if (removals.get(id)?.undo() === true) dismissDeleted(notices, id);
      return;
    }
    const earlier = [...removals.values()];
    const removal = remove(id);
    if (removal === undefined) return;
    for (const one of earlier) one.takeOver(removal);
    // Alone, it goes and comes with the line, which is seen.
    if (removal.below > 0) sayRemoved(removal, line);
  };

  const showIn = ({ openChoice, ask, move }: TaskQuestions): TasksInEditor => {
    let view: EditorView | undefined;
    /** The tag the choice was last opened from. */
    let chosenFrom: HTMLElement | undefined;
    const choose: NoteTasks["choose"] = (line, tag, byPointer) => {
      const on = view;
      const checkbox = on === undefined ? undefined : checkboxOf(on.content.note(), line);
      if (on === undefined || checkbox === undefined) return;
      const task = taskOf(taskIdOfLine(on.content.note(), line));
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
          if (task === undefined) makeTask(on.content, now, day);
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
          on.content.linkTask(now, undefined);
          sayRemoved(removal, now);
        },
      });
    };
    return {
      forEditor: {
        tagOf: (id) => {
          const task = taskOf(id);
          return task === undefined ? undefined : tagFor(task, localDay(clock.now()));
        },
        choose,
        finishing: (lines) => finishing(lines, ask),
        linkMoved,
      },
      follow: (followed) => {
        view = followed;
        const closeIfGone = () => {
          if (chosenFrom === undefined || chosenFrom.isConnected) return;
          chosenFrom = undefined;
          openChoice(undefined);
        };
        closingGone.add(closeIfGone);
        const stops = [
          () => closingGone.delete(closeIfGone),
          store.subscribe(followed.refreshTaskTags),
          watchToday(clock, followed.refreshTaskTags),
          followed.onLineLeft(() => alignNow()),
        ];
        return () => {
          for (const stop of stops) stop();
          view = undefined;
          closeIfGone();
          // Nothing is typed on its line any more.
          alignNow();
        };
      },
    };
  };

  return {
    showIn,
    follow: (followed) => {
      content = followed;
      matched = new Map();
      ready = false;
      finishedEarly = new Map();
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
          // Each edit tells this note too, which is about to be told by the lines.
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
      alignNow = align;
      const getReady = () => {
        ready = true;
        if (finishedEarly.size > 0) {
          const early = finishedEarly;
          followed.alignTaskLines((note) => {
            const finished = taskLinesOf(note).filter(
              ({ id, status }) => early.has(id) && status !== "open",
            );
            // One question after the other, all where the last was finished.
            const ask = [...early.values()].at(-1);
            return stopped || ask === undefined ? [] : finishing(finished, ask);
          });
        }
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

      const hasTaskLines = () => taskLinesOf(followed.note()).length > 0;
      const note = followed.note();
      const notRead = () => store.getSnapshot().off?._tag === "NotRead";
      const hasCheckbox = note.lines.some((_, line) => checkboxOf(note, line) !== undefined);
      // Most notes have nothing to do with tasks: opening one is one read.
      if (hasTaskLines() || (notRead() && hasCheckbox)) void readTasks();
      else getReady();
      const closeGone = () => {
        for (const closeIfGone of closingGone) closeIfGone();
      };
      // Another version of the note took the place of what was followed.
      closeGone();
      const onHidden = () => {
        if (document.visibilityState === "hidden") settle();
      };
      // Before what writes everything then, which hears of it on the document too.
      document.addEventListener("visibilitychange", onHidden, { capture: true });
      const stops = [
        () => document.removeEventListener("visibilitychange", onHidden, { capture: true }),
        store.subscribe(align),
        followed.onTextChange(() => {
          closeGone();
          // A task line pasted where there was none.
          if (ready && notRead() && hasTaskLines()) void store.read();
          align();
        }),
      ];
      return {
        settle,
        stop: () => {
          stopped = true;
          for (const stop of stops) stop();
          content = undefined;
          alignNow = () => undefined;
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
