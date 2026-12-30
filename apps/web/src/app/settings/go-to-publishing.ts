import { type RefObject, useEffect } from "react";
import type { PaneItem } from "@kushi/core/core/panes/index.ts";

/** Whether the section is to be gone to once it is there, and what does it while it is. */
let wanted = false;
const shown = new Set<() => void>();

/** Opens the settings page at 發布: from a note that cannot be published before that is set. */
export const goToPublishingSettings = (opening: {
  readonly open: (item: PaneItem) => void;
}): void => {
  wanted = true;
  opening.open({ kind: "settings" });
  for (const go of shown) go();
};

/** Has the page scroll to `heading`, with the focus on it, when that is what the page was opened for. */
export const useGoneTo = (heading: RefObject<HTMLElement | null>): void => {
  useEffect(() => {
    const go = () => {
      if (!wanted) return;
      wanted = false;
      // After the page has put itself where it was last, and the focus on its own heading.
      requestAnimationFrame(() => {
        heading.current?.focus({ preventScroll: true });
        heading.current?.scrollIntoView({ block: "start" });
      });
    };
    go();
    shown.add(go);
    return () => void shown.delete(go);
  }, [heading]);
};
