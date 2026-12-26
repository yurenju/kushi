import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { useTagSuggestions } from "./tag-suggestions.tsx";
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
  /** The box's id, for who puts the focus in it. */
  readonly boxId?: string;
  readonly onFocus?: () => void;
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
  const box = useRef<HTMLInputElement>(null);
  const tags = useTagSuggestions(box);
  const onKeyDown = (event: KeyboardEvent) => {
    if (tags.onKey(event)) return;
    if (isInputMethodKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      flushSync(() => {
        if (props.onAdd(title)) type("");
      });
      // The task added is over it now, and may have pushed it out of sight.
      box.current?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Escape" && onEscape !== undefined) {
      event.preventDefault();
      onEscape();
    }
  };
  return (
    <>
      <label className="task-add-row">
        <PlusIcon />
        <input
          ref={box}
          id={props.boxId}
          type="text"
          aria-label={label}
          placeholder={label}
          autoComplete="off"
          enterKeyHint="done"
          value={title}
          onChange={(event) => type(event.target.value)}
          onFocus={props.onFocus}
          {...tags.boxProps}
          {...compositionProps}
          onKeyDown={onKeyDown}
        />
      </label>
      {tags.list}
    </>
  );
};
