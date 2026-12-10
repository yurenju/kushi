import { isCommandKeyOnly } from "./input.ts";
import { LINK_CLASS } from "./render.ts";

/** Schemes a link may open. Anything else, such as `javascript:`, opens nothing. */
const OPENABLE_PROTOCOLS = new Set(["http:", "https:", "mailto:"]);

/**
 * Opens a link in a new tab on Cmd+click (Ctrl+click off Apple platforms).
 * The press is taken over, so the caret does not move and the link stays
 * collapsed. A plain click only places the caret. Returns a function that
 * stops listening.
 */
export const attachLinkOpening = (root: HTMLElement): (() => void) => {
  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0 || !isCommandKeyOnly(event)) return;
    const link = event.target instanceof Element ? event.target.closest(`.${LINK_CLASS}`) : null;
    if (!(link instanceof HTMLElement) || !root.contains(link)) return;
    event.preventDefault();
    const url = URL.parse(link.dataset["url"] ?? "");
    if (url !== null && OPENABLE_PROTOCOLS.has(url.protocol)) {
      window.open(url.href, "_blank", "noopener,noreferrer");
    }
  };
  root.addEventListener("mousedown", onMouseDown);
  return () => root.removeEventListener("mousedown", onMouseDown);
};
