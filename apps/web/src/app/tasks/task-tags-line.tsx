import { useRef } from "react";
import { tagsBeside, type Task, writtenTag } from "@kushi/core/core/tasks/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { useTagDialog } from "./tag-dialog.tsx";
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
  const { task } = props;
  const { off } = useTasks();
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const { button, buttonProps, dialog } = useTagDialog({
    label: t(tagsMessages.changeTags),
    className: "tag-picker-popover",
    box,
    // Not the box: most tags are only checked, and the keyboard would cover them.
    focusInSheet: list,
    // What is half typed in the title may have tags of its own.
    beforeOpen: props.beforeOpen,
    children: () => <TagPicker task={task} box={box} list={list} />,
  });
  const tags = tagsBeside(task);
  if (tags.length === 0 && (task.tags.length > 0 || off !== undefined)) return null;
  const written = tags.map(writtenTag);
  const shown = written.map((tag) => (
    <span key={tag} className="task-tag">
      {tag}
    </span>
  ));
  if (off !== undefined) return <p className="task-tags-line">{shown}</p>;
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
        {...buttonProps}
      >
        {written.length === 0 ? t(tagsMessages.addTags) : shown}
      </button>
      {dialog}
    </>
  );
};
