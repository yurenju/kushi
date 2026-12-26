import { type RefObject, useRef } from "react";
import type { Day } from "@kushi/core/core/tasks/index.ts";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { SheetDays } from "./day-chips.tsx";
import { NewTaskForm } from "./new-task-form.tsx";
import type { TaskDraft } from "./new-task.tsx";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/**
 * 新增任務 in the phone layout (TaskPage in docs/design-system.md): the box,
 * the days and 新增, in a Bottom Sheet above the keyboard. Adding closes it.
 * While tasks cannot be changed it says why, and what is typed stays.
 */
export const AddTaskSheet = (props: {
  readonly today: Day;
  /** What the box says while it is empty. */
  readonly hint: string;
  readonly draft: TaskDraft;
  readonly onDraft: (draft: TaskDraft) => void;
  /** Adds the draft; false when it was not added. */
  readonly onAdd: () => boolean;
  readonly opener: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
}) => {
  const { draft, onDraft, onAdd } = props;
  const box = useRef<HTMLInputElement>(null);
  return (
    <BottomSheet
      label={t(tasksMessages.addTask)}
      opener={props.opener}
      onClose={props.onClose}
      focusOn={() => box.current}
    >
      {(close) => (
        <div className="task-sheet">
          <NewTaskForm
            {...{ box, hint: props.hint, draft, onDraft, onAdd, close }}
            headClass="add-task-head"
          >
            {(add, choose) => (
              <>
                <SheetDays today={props.today} day={draft.day} withNone={false} onChoose={choose} />
                <button
                  type="button"
                  className="button button-primary add-task-button"
                  onClick={add}
                >
                  {t(tasksMessages.add)}
                </button>
              </>
            )}
          </NewTaskForm>
        </div>
      )}
    </BottomSheet>
  );
};
