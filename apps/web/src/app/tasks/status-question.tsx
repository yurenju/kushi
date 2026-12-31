import { type ReactNode, useCallback, useId, useState } from "react";
import type { Finished, StatusQuestion } from "@kushi/core/workflows/tasks/asking-below.ts";
import { BottomSheet, useOpenedFrom } from "../shell/bottom-sheet.tsx";
import { useClickOutside } from "../shell/click-outside.ts";
import { useModalDialog } from "../shell/dialog.tsx";
import { MenuList } from "../shell/menu-list.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import "../styles/tasks.css";
import { t } from "../../lib/i18n/index.ts";
import { tasksMessages } from "./tasks.messages.ts";

/** `ask` for `askingBelow`, and the question while there is one: to be put on the page. */
export const useStatusQuestion = (): {
  readonly ask: (question: StatusQuestion) => void;
  readonly question: ReactNode;
} => {
  /** With a key of its own: two in a row may be about the same task, or differ in nothing. */
  const [asked, setAsked] = useState<{ readonly question: StatusQuestion; readonly key: string }>();
  const ask = useCallback(
    (question: StatusQuestion) => setAsked({ question, key: crypto.randomUUID() }),
    [],
  );
  const phone = usePhoneLayout();
  const Question = phone ? QuestionSheet : QuestionDialog;
  return {
    ask,
    question: asked !== undefined && (
      <Question
        key={asked.key}
        question={asked.question}
        onClose={() => setAsked((now) => (now === asked ? undefined : now))}
      />
    ),
  };
};

type QuestionProps = {
  readonly question: StatusQuestion;
  /** Closed, answered or not. */
  readonly onClose: () => void;
};

const titleOf = ({ title, status }: StatusQuestion) =>
  t(status === "done" ? tasksMessages.finishQuestion : tasksMessages.cancelQuestion, { title });

const textOf = ({ open }: StatusQuestion) => t(tasksMessages.openBelow, { count: open });

/** The answers, the one that changes the least first. */
const answersTo = ({
  status,
}: StatusQuestion): readonly {
  readonly label: string;
  readonly below: Finished | undefined;
}[] =>
  status === "done"
    ? [
        { label: t(tasksMessages.finishOnlyThis), below: undefined },
        { label: t(tasksMessages.finishCancelsBelow), below: "cancelled" },
        { label: t(tasksMessages.finishAll), below: "done" },
      ]
    : [
        { label: t(tasksMessages.cancelOnlyThis), below: undefined },
        { label: t(tasksMessages.cancelAll), below: "cancelled" },
      ];

/** The question as a Dialog (docs/design-system.md). Esc or a click outside changes nothing. */
const QuestionDialog = ({ question, onClose }: QuestionProps) => {
  const { dialog, end } = useModalDialog();
  // Not `closedby="any"`: a box in a note is checked as the button goes down, and letting go would close it.
  const outside = useClickOutside(dialog, () => end(onClose));
  const ids = useId();
  const answers = answersTo(question);
  return (
    <dialog
      ref={dialog}
      className="dialog"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      {...outside}
      onClose={() => end(onClose)}
    >
      <h1 id={`${ids}-title`} className="dialog-title">
        {titleOf(question)}
      </h1>
      <p id={`${ids}-text`} className="dialog-text">
        {textOf(question)}
      </p>
      <div className="dialog-actions">
        {answers.map(({ label, below }, index) => (
          <button
            key={label}
            type="button"
            className={index === answers.length - 1 ? "button button-primary" : "button"}
            onClick={() =>
              end(() => {
                onClose();
                question.onAnswer(below);
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
    </dialog>
  );
};

/** The question in the phone layout. */
const QuestionSheet = ({ question, onClose }: QuestionProps) => {
  const opener = useOpenedFrom();
  return (
    <BottomSheet
      label={titleOf(question)}
      title={titleOf(question)}
      opener={opener}
      onClose={onClose}
    >
      {(close) => (
        <>
          <p className="status-question-text">{textOf(question)}</p>
          <MenuList
            label={titleOf(question)}
            groups={[answersTo(question)]}
            onChoose={({ below }) => {
              close();
              question.onAnswer(below);
            }}
          />
        </>
      )}
    </BottomSheet>
  );
};
