import { type RefObject, useEffect, useEffectEvent } from "react";

/**
 * Calls `onLeave` once the person goes on outside `area` while it is
 * `active`: the keyboard's focus goes there, or something there is clicked.
 * A click counts as it ends, not as the button goes down: what closes on
 * leaving moves the page, and what was pressed would no longer be under the
 * pointer. `onLeave` is called before the click does anything, to change the
 * page at once. A dialog that comes back to where it was called up
 * (`COMES_BACK`) is not outside, nor is another window.
 */
export const useLeaving = (
  area: RefObject<HTMLElement | null>,
  active: boolean,
  onLeave: () => void,
): void => {
  const leave = useEffectEvent(onLeave);
  useEffect(() => {
    const element = area.current;
    if (!active || element === null) return undefined;
    /** Whether a press that went down outside is not over yet. */
    let pressed = false;
    const isOutside = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      !element.contains(target) &&
      target.closest("dialog[data-comes-back]") === null;
    const endPress = () => {
      if (!pressed) return;
      pressed = false;
      leave();
    };
    const onPointerDown = ({ target }: PointerEvent) => {
      pressed = isOutside(target);
    };
    const onPointerUp = ({ pointerType }: PointerEvent) => {
      // A click, if one comes, comes first; after a drag, or with another button, none does.
      // A finger's may come later: only the click tells there.
      if (pressed && pointerType === "mouse") setTimeout(endPress, 0);
    };
    const dropPress = () => {
      pressed = false;
    };
    const onFocusOut = ({ relatedTarget }: FocusEvent) => {
      // Pressed, it goes on with the click. With no other target, the focus is only gone.
      if (!pressed && isOutside(relatedTarget)) leave();
    };
    document.addEventListener("pointerdown", onPointerDown, { capture: true });
    document.addEventListener("pointerup", onPointerUp, { capture: true });
    // A finger that scrolls.
    document.addEventListener("pointercancel", dropPress, { capture: true });
    document.addEventListener("keydown", dropPress, { capture: true });
    document.addEventListener("click", endPress, { capture: true });
    element.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("pointerup", onPointerUp, { capture: true });
      document.removeEventListener("pointercancel", dropPress, { capture: true });
      document.removeEventListener("keydown", dropPress, { capture: true });
      document.removeEventListener("click", endPress, { capture: true });
      element.removeEventListener("focusout", onFocusOut);
    };
  }, [area, active]);
};
