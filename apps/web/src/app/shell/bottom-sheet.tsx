import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
} from "react";
import { useBackCloses } from "./back-closes.ts";
import { useClickOutside } from "./click-outside.ts";
import { useDragDown } from "./drag-down.ts";
import { onVisibleAreaChange } from "./visible-area.ts";

/** What is in the sheet: rendered apart, so that `close` is handed on, not run, while rendering. */
const Contents = (props: {
  readonly close: () => void;
  readonly children: (close: () => void) => ReactNode;
}) => props.children(props.close);

/** For a sheet's `opener`: what was pressed, or what had the focus before the sheet it was pressed in. */
export const useOpenedFrom = (): RefObject<HTMLElement | null> => {
  const [opener] = useState(() => ({
    current: document.activeElement instanceof HTMLElement ? document.activeElement : null,
  }));
  return opener;
};

/**
 * A Bottom Sheet (底部面板, docs/design-system.md): a modal dialog at the
 * bottom of the phone layout's window. It is open for as long as it is
 * rendered. Dragging it down, a tap outside, Esc and the system's back close
 * it, and the focus goes back to `opener`. What is in it scrolls when it is
 * too tall, inside the element right around `children`.
 */
export const BottomSheet = (props: {
  /** The sheet's accessible name. */
  readonly label: string;
  /** What it is about, in one quiet line at the top: the note's name, say. */
  readonly title?: ReactNode;
  /** The button that opened it. */
  readonly opener: RefObject<HTMLElement | null>;
  /** What in it has the focus as it opens; the first thing that can, when left out. */
  readonly focusOn?: () => Pick<HTMLElement, "focus"> | null;
  /**
   * For a sheet that shows something further in: goes back to what it showed
   * before. Esc and Android's back do this in place of closing it; for the
   * other phones' back, the history needs an entry too (`useBackCloses`).
   */
  readonly onStepBack?: (() => void) | undefined;
  /** It is closed: render it no more. */
  readonly onClose: () => void;
  /**
   * What is in it. `close` closes the sheet there and then, the focus back
   * on `opener`: call it before doing what was chosen, since nothing outside
   * the sheet can take the focus while it is open.
   */
  readonly children: (close: () => void) => ReactNode;
}) => {
  const { opener } = props;
  const first = useEffectEvent(() => props.focusOn?.());

  const {
    sheet: dialog,
    scroller,
    handlers,
  } = useDragDown<HTMLDialogElement>({ onDraggedAway: () => close() });
  const close = () => {
    if (dialog.current?.open !== true) return;
    dialog.current.close();
    // Not left to the dialog: Safari does not focus a button that is tapped,
    // so what had the focus before may be the editor.
    opener.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return undefined;
    // Asked before it is shown: that gives the focus to something in it already,
    // a text box in Firefox, which is not one the person was typing in.
    const focused = first();
    element.showModal();
    focused?.focus();
    return () => element.close();
  }, [dialog]);
  useBackCloses(close);

  // The keyboard makes the sheet lower: a box typed in further down stays in
  // sight. The editor sees to that itself (typing-area.ts).
  useEffect(
    () =>
      onVisibleAreaChange(() => {
        const { activeElement } = document;
        if (
          (activeElement instanceof HTMLInputElement ||
            activeElement instanceof HTMLTextAreaElement) &&
          scroller.current?.contains(activeElement) === true
        ) {
          activeElement.scrollIntoView({ block: "nearest" });
        }
      }),
    [scroller],
  );

  const outside = useClickOutside(dialog, close);

  return (
    <dialog
      ref={dialog}
      className="bottom-sheet"
      aria-label={props.label}
      {...handlers}
      onPointerDown={(event) => {
        outside.onPointerDown(event);
        handlers.onPointerDown(event);
      }}
      onClick={outside.onClick}
      onCancel={(event) => {
        if (props.onStepBack === undefined || event.target !== dialog.current) return;
        event.preventDefault();
        props.onStepBack();
      }}
      onClose={() => {
        // Closed and shown again before the event came: strict mode's second mount.
        if (dialog.current?.open !== true) props.onClose();
      }}
    >
      <div className="bottom-sheet-head">
        <div className="bottom-sheet-grip" />
        {props.title !== undefined && <p className="bottom-sheet-title">{props.title}</p>}
      </div>
      <div ref={scroller} className="bottom-sheet-body">
        <Contents close={close}>{props.children}</Contents>
      </div>
    </dialog>
  );
};
