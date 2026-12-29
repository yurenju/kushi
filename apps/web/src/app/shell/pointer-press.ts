/** What the browser says of a press of the pointer, for who follows one that may become a drag. */
import { platform } from "../../editor/view/index.ts";

/**
 * Whether a press starts a gesture: the main button's. On a Mac Ctrl and a
 * click open a menu, which may keep the release to itself.
 */
export const startsGesture = (event: {
  readonly button: number;
  readonly ctrlKey: boolean;
}): boolean => event.button === 0 && !(event.ctrlKey && platform() === "apple");

/** Whether the main button, or the finger, is down in `buttons` (`PointerEvent.buttons`). */
export const isPressed = ({ buttons }: { readonly buttons: number }): boolean => buttons % 2 === 1;

/** Whether a move of the pointer says the main button was let go: so it does while another one stays down. */
export const isLetGo = (event: { readonly button: number; readonly buttons: number }): boolean =>
  event.button === 0 && event.buttons !== 0 && !isPressed(event);

/**
 * Keeps the browser's click at the end of the press going on from doing
 * anything, whatever becomes of what was pressed until then. A click by a key, or
 * a script, is another.
 */
export const withoutClick = (): void => {
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  const swallow = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
    over.abort();
  };
  window.addEventListener("click", swallow, options);
  // With the next press, that one had none.
  window.addEventListener("pointerdown", () => over.abort(), options);
};
