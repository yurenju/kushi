import { type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import { MARKER_WORDS_MOST, type MarkerCode } from "@kushi/core/sync/diagnostics/index.ts";
import type { MarkedProblem } from "../../adapters/diagnostics.ts";
import { fromPromise, match } from "@kushi/core/lib/result/index.ts";
import { isCompositionEvent } from "../../editor/view/index.ts";
import { useModalDialog } from "./dialog.tsx";
import { commonMessages } from "../common.messages.ts";
import { markProblemMessages } from "./mark-problem.messages.ts";
import { t } from "../../lib/i18n/index.ts";

type MarkProblemDialogProps = {
  /** Whether the server cannot be reached now, so the marker waits on this device. */
  readonly offline: boolean;
  /** Whether that is as the server takes nothing from this device, which has a connection (`RemoteView.trouble`). */
  readonly refused: boolean;
  /** The person marked a problem, with what they wrote. */
  readonly onMark: (words: string) => MarkedProblem;
  /** Closed, marked or not: 取消, 關閉, Esc, a click outside or the system's back. */
  readonly onClose: () => void;
};

/**
 * 標記問題…: a modal dialog (Dialog in docs/design-system.md) that asks what
 * happened, which may be left empty, and then shows the marker's code
 * (問題標記, GLOSSARY.md) to copy. Closed before 標記, it marks nothing. It
 * opens as it mounts; unmount it once it closes.
 */
export const MarkProblemDialog = (props: MarkProblemDialogProps) => {
  const { dialog } = useModalDialog();
  const [code, setCode] = useState<MarkerCode | undefined>(undefined);
  /** Whether the marker could not be sent; until the device is back online, which sends it. */
  const [waiting, setWaiting] = useState(false);
  const [wasOffline, setWasOffline] = useState(props.offline);
  if (wasOffline !== props.offline) {
    setWasOffline(props.offline);
    if (!props.offline) setWaiting(false);
  }
  const close = () => dialog.current?.close();
  const mark = (words: string) => {
    const marked = props.onMark(words);
    setCode(marked.code);
    void marked.waiting.then(setWaiting);
  };
  return (
    <ProblemDialog
      ref={dialog}
      title={t(code === undefined ? markProblemMessages.title : markProblemMessages.marked)}
      onClose={props.onClose}
    >
      {code === undefined ? (
        <WhatHappened
          explanation={t(markProblemMessages.sentAsIs)}
          action={t(markProblemMessages.mark)}
          onSubmit={mark}
          onCancel={close}
        />
      ) : (
        <Marked code={code} onClose={close}>
          {t(
            props.offline && !props.refused
              ? markProblemMessages.waitsOffline
              : waiting || props.refused
                ? markProblemMessages.waits
                : markProblemMessages.whatNext,
          )}
        </Marked>
      )}
    </ProblemDialog>
  );
};

/**
 * 標記問題… for a vault on this computer (本機模式), which has no server to
 * send to: the same question, then the diagnostic file (診斷檔) to download
 * in place of a code. It closes as it asks for the file.
 */
export const MarkProblemInFileDialog = (props: {
  /** The person asked for the file, with what they wrote. */
  readonly onDownload: (words: string) => void;
  readonly onClose: () => void;
}) => {
  const { dialog } = useModalDialog();
  const close = () => dialog.current?.close();
  return (
    <ProblemDialog ref={dialog} title={t(markProblemMessages.title)} onClose={props.onClose}>
      <WhatHappened
        explanation={t(markProblemMessages.inFile)}
        action={t(markProblemMessages.download)}
        onSubmit={(words) => {
          props.onDownload(words);
          close();
        }}
        onCancel={close}
      />
    </ProblemDialog>
  );
};

const ProblemDialog = (props: {
  readonly ref: RefObject<HTMLDialogElement | null>;
  readonly title: string;
  readonly children: ReactNode;
  readonly onClose: () => void;
}) => {
  const title = useId();
  return (
    <dialog
      ref={props.ref}
      className="dialog mark-problem-dialog"
      aria-labelledby={title}
      closedby="any"
      onClose={props.onClose}
    >
      <h1 id={title} className="dialog-title">
        {props.title}
      </h1>
      {props.children}
    </dialog>
  );
};

/** The first step: one line of what happened, where it goes, and the button that marks. */
const WhatHappened = (props: {
  /** Where what is written goes. */
  readonly explanation: string;
  readonly action: string;
  readonly onSubmit: (words: string) => void;
  readonly onCancel: () => void;
}) => {
  const ids = useId();
  const box = useRef<HTMLInputElement>(null);
  const [words, setWords] = useState("");
  // React keeps `autoFocus` to itself, so the dialog would focus its first button.
  useEffect(() => box.current?.focus(), []);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(words);
      }}
    >
      <label className="mark-problem-field">
        {t(markProblemMessages.question)}
        <input
          ref={box}
          type="text"
          className="text-field"
          autoComplete="off"
          data-1p-ignore
          enterKeyHint="done"
          maxLength={MARKER_WORDS_MOST}
          aria-describedby={`${ids}-explanation`}
          value={words}
          onChange={(event) => setWords(event.currentTarget.value)}
          onKeyDown={(event) => {
            // An input method's Enter picks a candidate; it does not submit the form.
            if (event.key === "Enter" && isCompositionEvent(event.nativeEvent)) {
              event.preventDefault();
            }
          }}
        />
      </label>
      <p id={`${ids}-explanation`} className="dialog-text">
        {props.explanation}
      </p>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={props.onCancel}>
          {t(commonMessages.cancel)}
        </button>
        <button type="submit" className="button button-primary">
          {props.action}
        </button>
      </div>
    </form>
  );
};

/** The second step: the code, to copy, and what to do with it. */
const Marked = (props: {
  readonly code: MarkerCode;
  readonly children: ReactNode;
  readonly onClose: () => void;
}) => {
  const shown = useRef<HTMLOutputElement>(null);
  const copy = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  // The button that marked is gone, and the focus with it.
  useEffect(() => copy.current?.focus(), []);

  const copyCode = () =>
    void fromPromise(
      () => navigator.clipboard.writeText(props.code),
      () => undefined,
    ).then((result) =>
      match(result, {
        Ok: () => setCopied(true),
        // Selected, it can be copied by hand.
        Err: () => {
          if (shown.current !== null) getSelection()?.selectAllChildren(shown.current);
        },
      }),
    );

  return (
    <>
      <div className="mark-problem-code">
        <output ref={shown} aria-label={t(markProblemMessages.code)}>
          {props.code}
        </output>
        <button ref={copy} type="button" className="button" onClick={copyCode}>
          {t(copied ? markProblemMessages.copied : markProblemMessages.copy)}
        </button>
      </div>
      <p className="dialog-text">{props.children}</p>
      <div className="dialog-actions">
        <button type="button" className="button" onClick={props.onClose}>
          {t(commonMessages.close)}
        </button>
      </div>
    </>
  );
};
