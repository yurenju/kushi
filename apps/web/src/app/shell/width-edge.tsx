/** The line beside what can be made wider or narrower: the sidebar (側欄寬度) and a pane (窗格), in docs/design-system.md. */
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** How far an arrow key moves the edge, in px. */
const KEY_STEP = 16;
/** How far a press moves before it is a drag: less, and it changes no width. */
const SLOP = 3;

/** A `separator` dragged, or moved with the keyboard. */
export const WidthEdge = (props: {
  readonly className: string;
  /** Its accessible name. */
  readonly label: string;
  /** How wide what is before it is now, and can be. */
  readonly width: number;
  readonly min: number;
  readonly max: number;
  /** Told how wide what is before it is to be, in px, and whether a drag, which goes on, has it so. */
  readonly onResize: (to: number, dragging: boolean) => void;
  /** Pressed twice. */
  readonly onReset: () => void;
  /** Let go of after a drag. */
  readonly onDragged?: () => void;
  readonly style?: CSSProperties;
}) => {
  const { width, min, max, onResize } = props;
  /** Where the press began, how wide it was then, and whether it has become a drag. */
  const drag = useRef<{ readonly x: number; readonly width: number; moved: boolean } | undefined>(
    undefined,
  );
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width, moved: false };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent) => {
    const { current } = drag;
    if (current === undefined) return;
    const by = event.clientX - current.x;
    if (Math.abs(by) >= SLOP) current.moved = true;
    if (!current.moved) return;
    // Drawn now, not after the next frame: the note list, told of its new size
    // in that frame, draws at once too (note-where.tsx). That would draw a width
    // still waiting along with it and change the size again under the
    // ResizeObserver, which the browser reports as an error.
    flushSync(() => onResize(current.width + by, true));
  };
  const onLostPointerCapture = () => {
    const moved = drag.current?.moved;
    drag.current = undefined;
    setDragging(false);
    if (moved === true) props.onDragged?.();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const to = {
      ArrowLeft: width - KEY_STEP,
      ArrowRight: width + KEY_STEP,
      Home: min,
      End: max,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onResize(to, false);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      className={`width-edge ${props.className}`}
      style={props.style}
      data-dragging={dragging}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onLostPointerCapture={onLostPointerCapture}
      // The press selects no text and leaves the focus, and so the caret, where it is.
      onMouseDown={(event) => event.preventDefault()}
      onDoubleClick={props.onReset}
      onKeyDown={onKeyDown}
    />
  );
};
