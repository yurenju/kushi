import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { useBackCloses } from "./back-closes.ts";

/** One of what the dialog lists. */
export type Choice<Value> = {
  /** What it is, one of its kind in the list. */
  readonly id: string;
  readonly value: Value;
  readonly shows: ReactNode;
  /** Said beside it: 目前所在, say. */
  readonly note?: string | undefined;
  /** Why it cannot be chosen; absent when it can. */
  readonly problem?: string | undefined;
};

/** How many are listed at most: every note of a large vault would hold up the typing. */
export const MOST_LISTED = 200;

/**
 * Choosing one of many: a modal dialog (Dialog in docs/design-system.md)
 * with a box, and under it what `find` gives for what is typed there. ↑↓
 * go through them, Enter or a click chooses; one with a problem is said why
 * and not chosen. Esc, a click outside or 取消 close it.
 */
export const ChoiceDialog = <Value,>(props: {
  readonly open: boolean;
  /** What is listed: 目錄, say. */
  readonly kind: string;
  readonly title: string;
  readonly placeholder: string;
  /** The best of what `query` finds, at most `MOST_LISTED`, and how much it finds in all. */
  readonly find: (query: string) => {
    readonly found: readonly Choice<Value>[];
    readonly total: number;
  };
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** It closed, with the one chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: Choice<Value> | undefined) => void;
}) => {
  const { open, kind } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  useBackCloses(() => dialog.current?.close(), open);
  const ids = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Closing once: choosing one closes the dialog, which fires `close` too.
  const ended = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (!open || element === null) return;
    ended.current = false;
    setQuery("");
    setActive(0);
    element.showModal();
    // React keeps `autoFocus` to itself, so the dialog would focus its first button.
    box.current?.focus();
  }, [open]);

  const { found: listed, total } = open ? props.find(query) : { found: [], total: 0 };
  const activeIndex = Math.min(active, listed.length - 1);
  const chosen = listed[activeIndex];
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const problem = chosen?.problem;

  const end = (choice: Choice<Value> | undefined) => {
    if (!open || ended.current) return;
    ended.current = true;
    dialog.current?.close();
    props.onEnd(choice);
  };

  const choose = (choice: Choice<Value> | undefined) => {
    if (choice === undefined || choice.problem !== undefined) return;
    end(choice);
  };

  const step = (by: number) =>
    setActive(Math.max(0, Math.min(listed.length - 1, activeIndex + by)));

  // The chosen one stays in sight as ↑↓ go through a long list.
  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
  });

  return (
    <dialog
      ref={dialog}
      className="dialog choice-dialog"
      aria-labelledby={`${ids}-title`}
      closedby="any"
      onClose={() => end(undefined)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {props.title}
      </h1>
      <input
        ref={box}
        className="text-field"
        role="combobox"
        aria-label={`篩選${kind}`}
        aria-expanded
        aria-controls={`${ids}-list`}
        aria-autocomplete="list"
        aria-activedescendant={chosen === undefined ? undefined : optionId(activeIndex)}
        aria-describedby={problem === undefined ? undefined : problemId}
        placeholder={props.placeholder}
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          // An input method's keys pick its candidates; they choose nothing here.
          if (isCompositionEvent(event.nativeEvent)) return;
          const keys: Record<string, (() => void) | undefined> = {
            ArrowDown: () => step(1),
            ArrowUp: () => step(-1),
            Enter: () => choose(chosen),
          };
          const action = keys[event.key];
          if (action === undefined) return;
          event.preventDefault();
          action();
        }}
      />
      <ul id={`${ids}-list`} role="listbox" aria-label={kind} className="choice-dialog-list">
        {listed.map((choice, index) => (
          <li
            key={choice.id}
            id={optionId(index)}
            role="option"
            className="choice-dialog-option"
            aria-selected={choice === chosen}
            aria-disabled={choice.problem !== undefined}
            // Keeps focus in the box, so typing goes on filtering.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(choice)}
          >
            {choice.shows}
            {choice.note !== undefined && <span className="choice-dialog-note">{choice.note}</span>}
          </li>
        ))}
      </ul>
      {listed.length === 0 && <p className="choice-dialog-status">沒有相符的{kind}</p>}
      {total > listed.length && (
        <p className="choice-dialog-status">還有 {total - listed.length} 個，打名稱縮小範圍。</p>
      )}
      {problem !== undefined && (
        <p id={problemId} className="choice-dialog-problem">
          {problem}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="button" onClick={() => end(undefined)}>
          取消
        </button>
        <button
          type="button"
          className="button"
          disabled={chosen === undefined || problem !== undefined}
          onClick={() => choose(chosen)}
        >
          {props.action}
        </button>
      </div>
    </dialog>
  );
};
