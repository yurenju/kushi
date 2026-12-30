/** An image of the vault on its way into a note, from the sidebar or by its name in another pane (窗格; file-drag.ts). */
import { nameOf } from "@kushi/core/core/vault/index.ts";
import type { WindowPoint } from "../../editor/view/index.ts";
import type { Taken } from "../shell/file-drag.ts";
import { isPressed } from "../shell/pointer-press.ts";

/** How far the pointer goes, in CSS pixels, before a press is a drag. */
const SLOP = 4;

export const carryImage = (
  press: PointerEvent,
  options: {
    readonly path: string;
    /** The page of the note, wherever on it the image can be let go of. */
    readonly page: HTMLElement;
    /** Shows where in the note it would go. */
    readonly showPlace: (point: WindowPoint | undefined) => boolean;
    readonly drop: (path: string, point: WindowPoint) => void;
  },
): Taken => {
  const { path, page, showPlace, drop } = options;
  let state: ReturnType<Taken["state"]> = "pressed";
  /** Its name, beside the pointer. */
  const name = document.createElement("div");
  name.className = "file-carried";
  name.setAttribute("aria-hidden", "true");
  name.textContent = nameOf(path);
  let last: WindowPoint = { x: press.clientX, y: press.clientY };
  const over = new AbortController();

  const isOverPage = ({ x, y }: WindowPoint): boolean => {
    const under = document.elementFromPoint(x, y);
    return under !== null && page.contains(under);
  };
  const draw = () => {
    name.style.translate = `${last.x}px ${last.y}px`;
    showPlace(isOverPage(last) ? last : undefined);
  };
  const moveTo = ({ clientX, clientY }: PointerEvent) => {
    last = { x: clientX, y: clientY };
    if (Math.hypot(clientX - press.clientX, clientY - press.clientY) > SLOP) state = "dragging";
  };
  const end = () => {
    state = "over";
    over.abort();
    name.remove();
    showPlace(undefined);
  };

  return {
    state: () => state,
    path: () => path,
    onDrag: () => {
      document.body.append(name);
      // The text moves under the pointer as the wheel turns.
      window.addEventListener("scroll", draw, {
        capture: true,
        passive: true,
        signal: over.signal,
      });
      draw();
    },
    move: (event) => {
      if (state === "over") return;
      // Let go where nobody told of it.
      if (!isPressed(event)) {
        end();
        return;
      }
      moveTo(event);
      if (name.isConnected) draw();
    },
    letGo: (event) => {
      moveTo(event);
      const isClick = state === "pressed";
      const isIn = isOverPage(last);
      end();
      if (!isClick && isIn) drop(path, last);
      return isClick;
    },
    cancel: end,
    subscribe: () => () => undefined,
  };
};
