import { type ReactNode, type RefObject, useId } from "react";
import { BottomSheet } from "../shell/bottom-sheet.tsx";
import { usePopover } from "../shell/use-popover.ts";
import { useSheetButton } from "../shell/use-sheet-button.ts";
import "../styles/task-tags.css";

/**
 * How a button opens the tags (標籤) to choose from: in a popover, the box
 * over them having the focus, or, in the phone layout, a Bottom Sheet. Spread
 * `buttonProps` on the button, put `button` on it, and `dialog` after it.
 */
export const useTagDialog = (options: {
  /** Its accessible name. */
  readonly label: string;
  /** The class of the popover. */
  readonly className: string;
  /** The box over the tags. */
  readonly box: RefObject<HTMLInputElement | null>;
  /** What has the focus first in the sheet. */
  readonly focusInSheet: RefObject<HTMLElement | null>;
  /** The button, when who renders it needs it too. */
  readonly button?: RefObject<HTMLButtonElement | null>;
  /** What is to be done first as it opens; it stays closed when that gives false. */
  readonly beforeOpen?: () => boolean;
  /** What is in it; `close` closes it. */
  readonly children: (close: () => void) => ReactNode;
}) => {
  const { label, box, focusInSheet, beforeOpen = () => true, children } = options;
  const id = useId();
  const { open, setOpen, close, popoverRef } = usePopover();
  const { inSheet, sheetOpen, button, sheetButtonProps, sheetProps } = useSheetButton(
    options.button,
  );
  const buttonProps = inSheet
    ? {
        ...sheetButtonProps,
        onClick: () => {
          if (beforeOpen()) sheetButtonProps.onClick();
        },
      }
    : ({
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        commandfor: id,
        command: "toggle-popover",
        // The popover opens after this.
        onClick: (event: { readonly preventDefault: () => void }) => {
          if (!beforeOpen()) event.preventDefault();
        },
      } as const);
  const dialog = inSheet ? (
    sheetOpen && (
      <BottomSheet {...sheetProps} label={label} focusOn={() => focusInSheet.current}>
        {children}
      </BottomSheet>
    )
  ) : (
    <div
      id={id}
      ref={popoverRef}
      popover="auto"
      role="dialog"
      aria-label={label}
      className={`menu ${options.className}`}
      onBeforeToggle={(event) => {
        if (event.newState === "open") setOpen(true);
      }}
      onToggle={(event) => {
        if (event.newState === "open") {
          box.current?.focus();
          return;
        }
        setOpen(false);
        // Pressed outside on nothing that takes the focus, it would be nowhere.
        if (document.activeElement === document.body) button.current?.focus();
      }}
    >
      {open && children(close)}
    </div>
  );
  return { button, buttonProps, dialog } as const;
};
