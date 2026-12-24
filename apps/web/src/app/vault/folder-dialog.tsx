import { useEffect, useId, useRef, useState } from "react";
import type { NotePath } from "@kushi/core/core/vault/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { useBackCloses } from "../shell/back-closes.ts";

/** A folder the dialog lists. */
export type FolderChoice = {
  /** Its path; undefined for the vault's root. */
  readonly folder: NotePath | undefined;
  /** Said beside it: 目前所在, say. */
  readonly note?: string;
  /** Why it cannot be chosen; absent when it can. */
  readonly problem?: string;
};

/** How the dialog shows a folder: its path from the root, the root itself as `/`. */
const shownFolder = (folder: NotePath | undefined): string => folder ?? "/";

/** The choices whose shown path has `query` in it, letters in any case. */
const filtered = (choices: readonly FolderChoice[], query: string): FolderChoice[] => {
  const lower = query.trim().toLowerCase();
  return choices.filter(({ folder }) => shownFolder(folder).toLowerCase().includes(lower));
};

/**
 * Choosing a folder of the vault: a modal dialog (Dialog in
 * docs/design-system.md) listing `choices`, filtered as a name is typed. ↑↓
 * go through them, Enter or a click chooses; one with a problem is said why
 * and not chosen. Esc, a click outside or 取消 close it.
 */
export const FolderDialog = (props: {
  readonly open: boolean;
  readonly title: string;
  readonly choices: readonly FolderChoice[];
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** It closed, with the folder chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: FolderChoice | undefined) => void;
}) => {
  const { open } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  useBackCloses(() => dialog.current?.close(), open);
  const ids = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // Closing once: choosing a folder closes the dialog, which fires `close` too.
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

  const listed = open ? filtered(props.choices, query) : [];
  const activeIndex = Math.min(active, listed.length - 1);
  const chosen = listed[activeIndex];
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const problem = chosen?.problem;

  const end = (choice: FolderChoice | undefined) => {
    if (!open || ended.current) return;
    ended.current = true;
    dialog.current?.close();
    props.onEnd(choice);
  };

  const choose = (choice: FolderChoice | undefined) => {
    if (choice === undefined || choice.problem !== undefined) return;
    end(choice);
  };

  const step = (by: number) =>
    setActive(Math.max(0, Math.min(listed.length - 1, activeIndex + by)));

  // The chosen folder stays in sight as ↑↓ go through a long list.
  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: "nearest" });
  });

  return (
    <dialog
      ref={dialog}
      className="dialog folder-dialog"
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
        aria-label="篩選目錄"
        aria-expanded
        aria-controls={`${ids}-list`}
        aria-autocomplete="list"
        aria-activedescendant={chosen === undefined ? undefined : optionId(activeIndex)}
        aria-describedby={problem === undefined ? undefined : problemId}
        placeholder="輸入目錄名稱篩選"
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          // An input method's keys pick its candidates; they do not choose a folder.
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
      <ul id={`${ids}-list`} role="listbox" aria-label="目錄" className="folder-dialog-list">
        {listed.map((choice, index) => (
          <li
            key={shownFolder(choice.folder)}
            id={optionId(index)}
            role="option"
            className="folder-dialog-option"
            aria-selected={choice === chosen}
            aria-disabled={choice.problem !== undefined}
            // Keeps focus in the box, so typing goes on filtering.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(choice)}
          >
            <span className="folder-dialog-folder">{shownFolder(choice.folder)}</span>
            {choice.note !== undefined && <span className="folder-dialog-note">{choice.note}</span>}
          </li>
        ))}
      </ul>
      {listed.length === 0 && <p className="folder-dialog-status">沒有相符的目錄</p>}
      {problem !== undefined && (
        <p id={problemId} className="folder-dialog-problem">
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
