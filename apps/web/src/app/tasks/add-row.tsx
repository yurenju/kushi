import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { PlusIcon } from "../icons.tsx";
import { useComposition } from "../shell/composition.ts";
import { type DayToFill, useFoundTasks, useLookedFor } from "./found-tasks.tsx";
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
  /** The day it adds to, when what is typed finds the tasks there are already as well, to put one of them on it. */
  readonly fills?: DayToFill;
}) => {
  const { label, onEscape } = props;
  const [title, setTitle] = useState(props.startsWith ?? "");
  const looked = useLookedFor(title);
  const type = (typed: string) => {
    setTitle(typed);
    props.onType?.(typed);
    if (!isComposing()) looked.lookFor(typed);
  };
  const { isComposing, isInputMethodKey, compositionProps } = useComposition((typed) =>
    looked.lookFor(typed),
  );
  const box = useRef<HTMLInputElement>(null);
  const tags = useTagSuggestions(box);
  const clear = () => {
    type("");
    // Also while composing: nothing is left to look for.
    looked.lookFor("");
  };
  const add = () => {
    flushSync(() => {
      if (props.onAdd(title)) clear();
    });
    // The task added is over it now, and may have pushed it out of sight.
    box.current?.scrollIntoView({ block: "nearest" });
  };
  const found = useFoundTasks(box, props.fills, looked, {
    isHidden: tags.isAtTag,
    onClear: clear,
    onAdd: add,
  });
  const onKeyDown = (event: KeyboardEvent) => {
    if (tags.onKey(event)) return;
    if (isInputMethodKey(event)) return;
    if (found.onKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      add();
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
          data-1p-ignore
          enterKeyHint="done"
          value={title}
          onChange={(event) => type(event.target.value)}
          onFocus={props.onFocus}
          {...tags.boxProps}
          {...found.boxProps}
          {...(tags.list !== null && { ...tags.boxProps, "aria-expanded": true })}
          {...compositionProps}
          onKeyDown={onKeyDown}
        />
      </label>
      {tags.list ?? found.list}
    </>
  );
};
