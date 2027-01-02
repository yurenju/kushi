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
  /** What the button that chooses says for this one, in place of the dialog's `action`. */
  readonly action?: string;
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
  /** Listed first whatever is typed, and apart from what `find` gives: 建立新的目錄…, say. */
  readonly always?: Choice<Value>;
  /** What choosing one of those `find` gives does: over them, in sight however far they are scrolled. */
  readonly about?: string;
  /** The button that chooses: 搬移. */
  readonly action: string;
  /** The button that closes it with none chosen; 取消 when left out. */
  readonly leave?: string;
  /** It closed, with the one chosen, or undefined for none: `open` is to be false. */
  readonly onEnd: (chosen: Choice<Value> | undefined) => void;
};

/**
 * Choosing one of many: a Dialog or, in the phone layout, a Bottom Sheet
 * (`DialogOrSheet`) with a box, and under it what `find` gives for what is typed there. ↑↓
 * go through them, Enter or a click chooses; one with a problem is said why
 * and not chosen. The first is the chosen one: `always` until something is
 * typed, then the best found. Esc, a click outside or 取消 close it; a sheet has no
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
  const { query, always, about, onEnd } = props;
  const kind = KINDS[props.kind];
  const ids = useId();
  /** The `id` of the one gone to: it stays the chosen one as others are listed before it. */
  const [active, setActive] = useState<string>();
  const { found, total } = props.find(query);
  const listed = always === undefined ? found : [always, ...found];
  const best = always !== undefined && query.trim() !== "" ? 1 : 0;
  const wentTo = listed.findIndex(({ id }) => id === active);
  const activeIndex = wentTo === -1 ? Math.min(best, listed.length - 1) : wentTo;
  const chosen = listed[activeIndex];
  const optionId = (index: number) => `${ids}-option-${index}`;
  const problemId = `${ids}-problem`;
  const aboutId = `${ids}-about`;
  const problem = chosen?.problem;

  const choose = (choice: Choice<Value> | undefined) => {
    if (choice === undefined || choice.problem !== undefined) return;
    onEnd(choice);
  };

  const show = (option: string) =>
    document
      .querySelector(`#${CSS.escape(`${ids}-list`)} ${option}`)
      ?.scrollIntoView({ block: "nearest" });
  /** Has the one at `index` be the chosen one, in sight in a long list. */
  const goTo = (index: number) => {
    flushSync(() => setActive(listed[index]?.id));
    show('[aria-selected="true"]');
  };
  const type = (typed: string) => {
    flushSync(() => {
      props.onQuery(typed);
      setActive(typed.trim() === "" ? undefined : props.find(typed).found[0]?.id);
    });
    // `always` too, when there is room for both.
    show('[role="option"]');
    show('[aria-selected="true"]');
  };
  const step = (by: number) => goTo(Math.max(0, Math.min(listed.length - 1, activeIndex + by)));
  const describedBy = [about && aboutId, problem && problemId].filter(Boolean).join(" ");

  const option = (choice: Choice<Value>, index: number) => (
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
        if (choice.problem !== undefined) setActive(choice.id);
        else choose(choice);
      }}
    >
      {choice.shows}
      {choice.note !== undefined && <span className="choice-dialog-note">{choice.note}</span>}
    </li>
  );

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
        aria-describedby={describedBy === "" ? undefined : describedBy}
        placeholder={props.placeholder}
        value={query}
        spellCheck={false}
        autoComplete="off"
        data-1p-ignore
        onChange={(event) => type(event.currentTarget.value)}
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
        {always !== undefined && option(always, 0)}
        {about !== undefined && (
          <li
            id={aboutId}
            role="presentation"
            className="choice-dialog-about"
            data-apart={always !== undefined || undefined}
          >
            {about}
          </li>
        )}
        {found.map((choice, index) => option(choice, index + (always === undefined ? 0 : 1)))}
      </ul>
      {found.length === 0 && <p className="choice-dialog-status">{t(kind.none)}</p>}
      {total > found.length && (
        <p className="choice-dialog-status">
          {t(choiceDialogMessages.more, { count: total - found.length })}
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
            {props.leave ?? t(commonMessages.cancel)}
          </button>
          <button
            type="button"
            className="button"
            disabled={chosen === undefined || problem !== undefined}
            onClick={() => choose(chosen)}
          >
            {chosen?.action ?? props.action}
          </button>
        </div>
      )}
    </>
  );
};
