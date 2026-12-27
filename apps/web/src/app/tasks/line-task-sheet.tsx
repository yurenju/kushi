import { taskName } from "@kushi/core/core/tasks/index.ts";
import { useLayoutEffect, useRef, useState } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { CheckboxIcon, MoveUnderIcon } from "../menu-icons.tsx";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { MenuList } from "../shell/menu-list.tsx";
import { SheetDays } from "./day-chips.tsx";
import type { LineTaskChoice } from "./note-tasks.ts";
import { useTasks, useTaskStore } from "./task-store.ts";
import { TasksOffNotice } from "./tasks-off-notice.tsx";
import { useToday } from "./use-today.ts";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** The note's text `tag` is in, if it has the focus. */
const textWith = (tag: HTMLElement): HTMLElement | null => {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused.contains(tag) ? focused : null;
};

/**
 * `LineTaskMenu` in the phone layout: a Bottom Sheet with the line's text,
 * the days, and for a task line 移到…底下 and 變回勾選框. The focus is not in the note's
 * text while it is open, so the keyboard goes away, and it comes back to the
 * text only if it was there. Closed without a choice, it changes nothing.
 */
export const LineTaskSheet = (props: {
  readonly choice: LineTaskChoice;
  readonly clock: Clock;
  readonly onClose: () => void;
}) => {
  const { choice } = props;
  const { tag, task } = choice;
  const title = taskName(choice);
  // As it is rendered first, before the sheet takes the focus.
  const [textFocused] = useState(() => textWith(tag));
  const opener = useRef(textFocused);
  const content = useRef<HTMLDivElement>(null);
  const today = useToday(props.clock);
  const store = useTaskStore();
  const { off } = useTasks();

  useLayoutEffect(() => {
    tag.setAttribute("aria-expanded", "true");
    return () => tag.removeAttribute("aria-expanded");
  }, [tag]);

  return (
    <BottomSheet
      label={t(task === undefined ? tasksMessages.makeTask : tasksMessages.dateMenuOf, { title })}
      title={title}
      opener={opener}
      onClose={props.onClose}
      // For a key, the first thing in it.
      focusOn={() => (choice.byPointer ? content.current : null)}
    >
      {(close) => (
        <div ref={content} className="task-sheet" tabIndex={-1}>
          {off === undefined ? (
            <>
              {(task === undefined || task.status === "open") && (
                <SheetDays
                  today={today}
                  day={task?.day}
                  withNone
                  onChoose={(day) => {
                    close();
                    choice.onChoose(day);
                  }}
                />
              )}
              {task !== undefined && (
                <div className="edit-task-actions">
                  <MenuList
                    label={t(tasksMessages.actionsOf)}
                    withIcons
                    groups={[
                      [
                        {
                          label: t(tasksMessages.moveUnder),
                          icon: MoveUnderIcon,
                          run: choice.onMove,
                        },
                        {
                          label: t(tasksMessages.backToCheckbox),
                          icon: CheckboxIcon,
                          run: choice.onUnlink,
                        },
                      ],
                    ]}
                    onChoose={({ run }) => {
                      close();
                      run();
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <TasksOffNotice off={off} onRetry={() => void store.read()} />
          )}
        </div>
      )}
    </BottomSheet>
  );
};
