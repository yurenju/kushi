import { type ReactNode, type RefObject, useEffect, useEffectEvent, useId, useRef } from "react";
import { BottomSheet, useOpenedFrom } from "./bottom-sheet.tsx";
import { useModalDialog } from "./dialog.tsx";
import { usePhoneLayout } from "./phone-layout.ts";

/** Closes it and then runs `then`, once. */
type End = (then: () => void) => void;

type DialogOrSheetProps = {
  readonly title: string;
  /** The dialog's class, besides `dialog`. */
  readonly className: string;
  /** What has the focus as it opens; the first thing that can, when left out. */
  readonly focusOn?: () => Pick<HTMLElement, "focus"> | null;
  /** It closed with nothing chosen: to be rendered no more. */
  readonly onClose: () => void;
  readonly children: (end: End) => ReactNode;
};

/**
 * What is chosen or filled in over the page: a Dialog or, in the phone
 * layout, a Bottom Sheet (docs/design-system.md). It is open for as long as
 * it is rendered. The window crossing 720px, the one takes the other's
 * place: what is typed is to be kept above it, and `focusOn` called again.
 */
export const DialogOrSheet = (props: DialogOrSheetProps) =>
  usePhoneLayout() ? <Sheet {...props} /> : <Modal {...props} />;

/** What is in it: rendered apart, so that `end` is handed on, not run, while rendering. */
const Contents = (props: { readonly end: End; readonly children: (end: End) => ReactNode }) =>
  props.children(props.end);

const Modal = (props: DialogOrSheetProps) => {
  const { dialog, end } = useModalDialog();
  const titleId = useId();
  // After `useModalDialog` has shown it.
  const focus = useEffectEvent(() => props.focusOn?.()?.focus());
  useEffect(() => focus(), []);
  return (
    <dialog
      ref={dialog}
      className={`dialog ${props.className}`}
      aria-labelledby={titleId}
      closedby="any"
      onClose={() => end(props.onClose)}
    >
      <h1 id={titleId} className="dialog-title">
        {props.title}
      </h1>
      <Contents end={end}>{props.children}</Contents>
    </dialog>
  );
};

const Sheet = (props: DialogOrSheetProps) => {
  const opener = useOpenedFrom();
  const ended = useRef(false);
  return (
    <BottomSheet
      label={props.title}
      title={props.title}
      opener={opener}
      {...(props.focusOn === undefined ? {} : { focusOn: props.focusOn })}
      onClose={() => endOnce(ended, props.onClose)}
    >
      {(close) => (
        <Contents
          end={(then) =>
            endOnce(ended, () => {
              close();
              then();
            })
          }
        >
          {props.children}
        </Contents>
      )}
    </BottomSheet>
  );
};

/** Closing it fires `close`, which is no second end. */
const endOnce = (ended: RefObject<boolean>, then: () => void): void => {
  if (ended.current) return;
  ended.current = true;
  then();
};
