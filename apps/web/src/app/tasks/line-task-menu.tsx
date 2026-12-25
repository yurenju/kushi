import { type KeyboardEvent, useEffectEvent, useLayoutEffect, useRef } from "react";
import type { Clock } from "@kushi/core/core/saving/index.ts";
import { MenuList } from "../shell/menu-list.tsx";
import { itemsIn } from "../shell/menu.ts";
import { DayChoice, type DayMenuItem } from "./day-choice.tsx";
import { MOVE_UNDER } from "./move-task.tsx";
import type { LineTaskChoice } from "./note-tasks.ts";
import { type TasksOff, useTasks } from "./task-store.ts";
import { tasksOffReason } from "./tasks-off-notice.tsx";
import { useToday } from "./use-today.ts";

/** Why nothing can become of a line as a task now; undefined while it can. */
const offReason = (off: TasksOff | undefined): string | undefined =>
  off === undefined ? undefined : (tasksOffReason(off) ?? "正在讀取任務…");

/** Shows `menu` from `tag`, which says it is open until the function returned hides it. */
const showFrom = (tag: HTMLElement, menu: HTMLElement): (() => void) => {
  menu.showPopover({ source: tag });
  tag.setAttribute("aria-expanded", "true");
  return () => {
    tag.removeAttribute("aria-expanded");
    menu.hidePopover();
  };
};

/**
 * What becomes of a checkbox or a task line (ListBlock in
 * docs/design-system.md), in a popover from what is drawn after it: a day,
 * or none, and for a task line 移到…底下 and 變回勾選框. A finished task's day is not
 * changed. It is open for as long as it is rendered. The focus is in it, on
 * its first item unless a pointer opened it, and goes back to the note's
 * text as it closes.
 */
export const LineTaskMenu = (props: {
  readonly choice: LineTaskChoice;
  readonly clock: Clock;
  readonly onClose: () => void;
}) => {
  const { choice } = props;
  const { tag, task, title, byPointer } = choice;
  const menu = useRef<HTMLDivElement>(null);
  const today = useToday(props.clock);
  const off = offReason(useTasks().off);

  const focusIn = useEffectEvent(() =>
    (byPointer ? menu.current : itemsIn(menu.current)[0])?.focus(),
  );
  useLayoutEffect(() => {
    const element = menu.current;
    if (element === null) return undefined;
    const hide = showFrom(tag, element);
    focusIn();
    return hide;
  }, [tag]);

  /** Closes the menu, the focus back in the text, then does what was chosen there. */
  const andClose = (run: () => void) => () => {
    menu.current?.hidePopover();
    run();
  };
  const more: DayMenuItem[] =
    task === undefined
      ? []
      : [
          { label: MOVE_UNDER, off, run: andClose(choice.onMove) },
          { label: "變回勾選框", off, run: andClose(choice.onUnlink) },
        ];
  const label = task === undefined ? `把「${title}」變成任務` : `「${title}」的日期`;
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // From here on the items move the focus themselves.
    if (event.target !== menu.current || event.key !== "ArrowDown") return;
    event.preventDefault();
    itemsIn(menu.current)[0]?.focus();
  };
  return (
    <div
      ref={menu}
      popover="auto"
      className="menu day-menu line-task-menu"
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onToggle={(event) => {
        // Closed and shown again before the event came: strict mode's second mount.
        if (event.newState === "closed" && menu.current?.matches(":popover-open") !== true) {
          props.onClose();
        }
      }}
    >
      {task === undefined || task.status === "open" ? (
        <DayChoice
          today={today}
          day={task?.day ?? null}
          label={label}
          off={off}
          more={more}
          onChoose={(day) => andClose(() => choice.onChoose(day))()}
        />
      ) : (
        <MenuList groups={[more]} label={label} onChoose={({ run }) => run()} />
      )}
    </div>
  );
};
