import { useEffect, useId, useRef, useState } from "react";
import { type NotePath, withoutNoteExtension } from "@kushi/core/core/vault/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { useBackCloses } from "../shell/back-closes.ts";

/** A folder or a note the dialog lists. */
export type PathChoice = {
  /** Its path; undefined for the vault's root. */
  readonly path: NotePath | undefined;
  /** Said beside it: 目前所在, say. */
  readonly note?: string;
  /** Why it cannot be chosen; absent when it can. */
  readonly problem?: string;
};

/** What there is to choose from. */
type Kind = "目錄" | "筆記";

/** How the dialog shows a folder or a note: its path from the root, a note's without `.md`, the root itself as `/`. */
const shownPath = (path: NotePath | undefined, kind: Kind): string =>
  path === undefined ? "/" : kind === "筆記" ? withoutNoteExtension(path) : path;

/** How many are listed at most: every note of a large vault would hold up the typing. */
const MOST_LISTED = 200;

/** The choices whose shown path has `query` in it, letters in any case. */
const filtered = (choices: readonly PathChoice[], query: string, kind: Kind): PathChoice[] => {
  const lower = query.trim().toLowerCase();
  return choices.filter(({ path }) => shownPath(path, kind).toLowerCase().includes(lower));
};

/**
 * Choosing a folder or a note of the vault: a modal dialog (Dialog in
 * docs/design-system.md) listing `choices`, filtered as a name is typed. ↑↓
 * go through them, Enter or a click chooses; one with a problem is said why
 * and not chosen. Esc, a click outside or 取消 close it.
 */
export const PathDialog = (props: {
  readonly open: boolean;
  readonly kind: Kind;
  readonly title: string;
  readonly choices: readonly PathChoice[];
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** It closed, with the one chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: PathChoice | undefined) => void;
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

  const matching = open ? filtered(props.choices, query, kind) : [];
  const listed = matching.slice(0, MOST_LISTED);
  const activeIndex = Math.min(active, listed.length - 1);
  const chosen = listed[activeIndex];
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const problem = chosen?.problem;

  const end = (choice: PathChoice | undefined) => {
    if (!open || ended.current) return;
    ended.current = true;
    dialog.current?.close();
    props.onEnd(choice);
  };

  const choose = (choice: PathChoice | undefined) => {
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
      className="dialog path-dialog"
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
        placeholder={`輸入${kind}名稱篩選`}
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
      <ul id={`${ids}-list`} role="listbox" aria-label={kind} className="path-dialog-list">
        {listed.map((choice, index) => (
          <li
            key={choice.path ?? "/"}
            id={optionId(index)}
            role="option"
            className="path-dialog-option"
            aria-selected={choice === chosen}
            aria-disabled={choice.problem !== undefined}
            // Keeps focus in the box, so typing goes on filtering.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(choice)}
          >
            <span className="path-dialog-path">{shownPath(choice.path, kind)}</span>
            {choice.note !== undefined && <span className="path-dialog-note">{choice.note}</span>}
          </li>
        ))}
      </ul>
      {listed.length === 0 && <p className="path-dialog-status">沒有相符的{kind}</p>}
      {matching.length > listed.length && (
        <p className="path-dialog-status">
          還有 {matching.length - listed.length} 個，打名稱縮小範圍。
        </p>
      )}
      {problem !== undefined && (
        <p id={problemId} className="path-dialog-problem">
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
