import { useId, useRef } from "react";
import { tagsBeside, type Task, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import { TagPicker } from "./tag-picker.tsx";
import { tagsMessages } from "./tags.messages.ts";
import { useTasks } from "./task-store.ts";
import "../styles/task-tags.css";

/**
 * The tags (標籤) of a task on a page of its own, under its day: one button
 * that opens them to be put on and taken off (`TagPicker`), in a popover or, in the
 * phone layout, a Bottom Sheet. While tasks cannot be changed they are only
 * shown. Nothing for a task called by its tags alone: they are its title.
 */
export const TaskTagsLine = (props: {
  readonly task: Task;
  /** What is to be done first as the tags open; they stay closed when it gives false. */
  readonly beforeOpen: () => boolean;
}) => {
  const { task, beforeOpen } = props;
  const { off } = useTasks();
  const popoverId = useId();
  const { open, setOpen, popoverRef } = usePopover();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton();
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const tags = tagsBeside(task);
  if (tags.length === 0 && (task.tags.length > 0 || off !== undefined)) return null;
  const written = tags.map(writtenTag);
  const shown = written.map((tag) => (
    <span key={tag} className="task-tag">
      {tag}
    </span>
  ));
  if (off !== undefined) return <p className="task-tags-line">{shown}</p>;

  const picker = <TagPicker task={task} box={box} list={list} />;
  const label = t(tagsMessages.changeTags);
  const popoverButtonProps = {
    "aria-haspopup": "dialog",
    "aria-expanded": open,
    commandfor: popoverId,
    command: "toggle-popover",
  } as const;
  return (
    <>
      <button
        ref={button}
        type="button"
        className="task-tags-line"
        aria-label={
          written.length === 0
            ? undefined
            : t(tagsMessages.changeTagsOf, { tags: written.join(" ") })
        }
        {...(inSheet ? sheetButtonProps : popoverButtonProps)}
        onClick={(event) => {
          // What is half typed in the title may have tags of its own. The popover opens after this.
          if (!beforeOpen()) event.preventDefault();
          else if (inSheet) sheetButtonProps.onClick();
        }}
      >
        {written.length === 0 ? t(tagsMessages.addTags) : shown}
      </button>
      {inSheet ? (
        sheetOpen && (
          // Not the box: most tags are only checked, and the keyboard would cover them.
          <BottomSheet {...sheetProps} label={label} focusOn={() => list.current}>
            {() => picker}
          </BottomSheet>
        )
      ) : (
        <div
          id={popoverId}
          ref={popoverRef}
          popover="auto"
          role="dialog"
          aria-label={label}
          className="menu tag-picker-popover"
          onBeforeToggle={(event) => {
            if (event.newState === "open") setOpen(true);
          }}
          onToggle={(event) => {
            if (event.newState === "open") {
              box.current?.focus();
              return;
            }
            setOpen(false);
            // Pressed outside on nothing that takes the focus, it would be nowhere.
            if (document.activeElement === document.body) button.current?.focus();
          }}
        >
          {open && picker}
        </div>
      )}
    </>
  );
};
