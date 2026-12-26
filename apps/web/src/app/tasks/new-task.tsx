import { useRef, useState } from "react";
import { type Day, type Tag, withTag, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { PlusIcon } from "../icons.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { AddTaskSheet } from "./add-task-sheet.tsx";
import { TaskInput } from "./task-input.tsx";
import { tagsMessages } from "./tags.messages.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** A task being typed, not added yet. */
export type TaskDraft = { readonly title: string; readonly day: Day | null };

/** With nothing typed. */
export const NO_DRAFT: TaskDraft = { title: "", day: null };

/**
 * Adding tasks on the task page: a box at its top or, in the phone layout, ＋
 * at the bottom right and its Bottom Sheet. What is typed is kept above both,
 * by the page, so it stays as the window crosses 720px, when the sheet is
 * closed and while 一週 is shown; only leaving the page, or adding it, lets
 * go of it.
 */
export const NewTask = (props: {
  readonly today: Day;
  /** The one tag (標籤) whose tasks are shown: a new task gets it too, to be among them. */
  readonly tag: Tag | undefined;
  readonly draft: TaskDraft;
  readonly onDraft: (draft: TaskDraft) => void;
}) => {
  const { tag, draft, onDraft } = props;
  const store = useTaskStore();
  const { off } = useTasks();
  const phone = usePhoneLayout();
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Whether the box takes over from a sheet that was open, and the focus with it. */
  const [takesOver, setTakesOver] = useState(false);
  const plus = useRef<HTMLButtonElement>(null);

  const [laidOutAsPhone, setLaidOutAsPhone] = useState(phone);
  if (phone !== laidOutAsPhone) {
    setLaidOutAsPhone(phone);
    setTakesOver(sheetOpen);
    // A title half typed stays in sight.
    setSheetOpen(phone && draft.title.trim() !== "");
  }

  const add = (): boolean => {
    const title = tag === undefined ? draft.title : withTag(draft.title, tag);
    if (store.add(title, draft.day) === undefined) return false;
    onDraft(NO_DRAFT);
    return true;
  };
  const retry = () => void store.read();
  const notice = off !== undefined && <TasksOffNotice off={off} onRetry={retry} />;
  const hint =
    tag === undefined
      ? t(tasksMessages.addTask)
      : t(tagsMessages.addTagged, { tag: writtenTag(tag) });
  const typed = { today: props.today, hint, draft, onDraft, onAdd: add };

  if (!phone) return notice || <TaskInput {...typed} takesFocus={takesOver} />;
  return (
    <>
      {notice}
      <button
        ref={plus}
        type="button"
        className="add-button"
        aria-label={t(tasksMessages.addTask)}
        aria-haspopup="dialog"
        onClick={() => setSheetOpen(true)}
      >
        <PlusIcon />
      </button>
      {sheetOpen && <AddTaskSheet {...typed} opener={plus} onClose={() => setSheetOpen(false)} />}
    </>
  );
};
