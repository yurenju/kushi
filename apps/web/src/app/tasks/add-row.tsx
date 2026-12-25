import { type KeyboardEvent, useState } from "react";
import { PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import "../styles/tasks.css";

/** The row at the end of a list of tasks that adds one: a title and Enter, again and again. */
export const AddRow = (props: {
  /** What it says while it is empty, its accessible name too. */
  readonly label: string;
  /** What was typed in it before, half a title. */
  readonly startsWith?: string | undefined;
  /** Tells what is typed in it by now, for the next time it opens. */
  readonly onType?: (title: string) => void;
  /** Adds a task; false when it was not added: what is typed stays. */
  readonly onAdd: (title: string) => boolean;
  /** Esc, when it is not an input method's. */
  readonly onEscape?: (() => void) | undefined;
}) => {
  const { label, onEscape } = props;
  const [title, setTitle] = useState(props.startsWith ?? "");
  const type = (typed: string) => {
    setTitle(typed);
    props.onType?.(typed);
  };
  const { isInputMethodKey, compositionProps } = useComposition();
  const onKeyDown = (event: KeyboardEvent) => {
    if (isInputMethodKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (props.onAdd(title)) type("");
    } else if (event.key === "Escape" && onEscape !== undefined) {
      event.preventDefault();
      onEscape();
    }
  };
  return (
    <label className="task-add-row">
      <PlusIcon />
      <input
        type="text"
        aria-label={label}
        placeholder={label}
        autoComplete="off"
        enterKeyHint="done"
        value={title}
        onChange={(event) => type(event.target.value)}
        {...compositionProps}
        onKeyDown={onKeyDown}
      />
    </label>
  );
};
