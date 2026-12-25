import { type ReactNode, type RefObject, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";
import { choiceDialogMessages } from "./choice-dialog.messages.ts";
import { DialogOrSheet } from "./dialog-or-sheet.tsx";
import { usePhoneLayout } from "./phone-layout.ts";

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

/** What a dialog can list, and what it says of it. */
const KINDS: Readonly<
  Record<"folder" | "note" | "task", Readonly<Record<"list" | "filter" | "none", Message>>>
> = {
  folder: {
    list: choiceDialogMessages.folders,
    filter: choiceDialogMessages.filterFolders,
    none: choiceDialogMessages.noFolders,
  },
  note: {
    list: choiceDialogMessages.notes,
    filter: choiceDialogMessages.filterNotes,
    none: choiceDialogMessages.noNotes,
  },
  task: {
    list: choiceDialogMessages.tasks,
    filter: choiceDialogMessages.filterTasks,
    none: choiceDialogMessages.noTasks,
  },
};

type ChoiceDialogProps<Value> = {
  /** What is listed. */
  readonly kind: keyof typeof KINDS;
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
};

/**
 * Choosing one of many: a Dialog or, in the phone layout, a Bottom Sheet
 * (`DialogOrSheet`) with a box, and under it what `find` gives for what is typed there. ↑↓
 * go through them, Enter or a click chooses; one with a problem is said why
 * and not chosen. Esc, a click outside or 取消 close it; a sheet has no
 * buttons, as any other.
 */
export const ChoiceDialog = <Value,>({
  open,
  ...props
}: ChoiceDialogProps<Value> & { readonly open: boolean }) => open && <OpenChoice {...props} />;

const OpenChoice = <Value,>(props: ChoiceDialogProps<Value>) => {
  const box = useRef<HTMLInputElement>(null);
  // Kept here, above the two layouts.
  const [query, setQuery] = useState("");
  const phone = usePhoneLayout();
  const focusBox = () => {
    const element = box.current;
    element?.focus();
    element?.setSelectionRange(element.value.length, element.value.length);
  };
  return (
    <DialogOrSheet
      title={props.title}
      className="choice-dialog"
      focusOn={() => ({ focus: focusBox })}
      onClose={() => props.onEnd(undefined)}
    >
      {(end) => {
        const choices = (
          <Choices
            {...props}
            box={box}
            query={query}
            onQuery={setQuery}
            onEnd={(chosen) => end(() => props.onEnd(chosen))}
            hasButtons={!phone}
          />
        );
        return phone ? <div className="choice-sheet">{choices}</div> : choices;
      }}
    </DialogOrSheet>
  );
};

const Choices = <Value,>(
  props: ChoiceDialogProps<Value> & {
    readonly box: RefObject<HTMLInputElement | null>;
    readonly query: string;
    readonly onQuery: (query: string) => void;
    readonly hasButtons: boolean;
  },
) => {
  const { query, onEnd } = props;
  const kind = KINDS[props.kind];
  const ids = useId();
  const [active, setActive] = useState(0);
  const { found: listed, total } = props.find(query);
  const activeIndex = Math.min(active, listed.length - 1);
  const chosen = listed[activeIndex];
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const problem = chosen?.problem;

  const choose = (choice: Choice<Value> | undefined) => {
    if (choice === undefined || choice.problem !== undefined) return;
    onEnd(choice);
  };

  /** Has the one at `index` be the chosen one, in sight in a long list. */
  const goTo = (index: number, typed = query) => {
    flushSync(() => {
      props.onQuery(typed);
      setActive(index);
    });
    document.getElementById(optionId(index))?.scrollIntoView({ block: "nearest" });
  };
  const step = (by: number) => goTo(Math.max(0, Math.min(listed.length - 1, activeIndex + by)));

  return (
    <>
      <input
        ref={props.box}
        className="text-field"
        role="combobox"
        aria-label={t(kind.filter)}
        aria-expanded
        aria-controls={`${ids}-list`}
        aria-autocomplete="list"
        aria-activedescendant={chosen === undefined ? undefined : optionId(activeIndex)}
        aria-describedby={problem === undefined ? undefined : problemId}
        placeholder={props.placeholder}
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => goTo(0, event.currentTarget.value)}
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
      <ul
        id={`${ids}-list`}
        role="listbox"
        aria-label={t(kind.list)}
        className="choice-dialog-list"
      >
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
            onClick={() => {
              // Not chosen, it is said why.
              if (choice.problem !== undefined) setActive(index);
              else choose(choice);
            }}
          >
            {choice.shows}
            {choice.note !== undefined && <span className="choice-dialog-note">{choice.note}</span>}
          </li>
        ))}
      </ul>
      {listed.length === 0 && <p className="choice-dialog-status">{t(kind.none)}</p>}
      {total > listed.length && (
        <p className="choice-dialog-status">
          {t(choiceDialogMessages.more, { count: total - listed.length })}
        </p>
      )}
      {problem !== undefined && (
        <p id={problemId} className="choice-dialog-problem">
          {problem}
        </p>
      )}
      {props.hasButtons && (
        <div className="dialog-actions">
          <button type="button" className="button" onClick={() => onEnd(undefined)}>
            {t(commonMessages.cancel)}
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
      )}
    </>
  );
};
