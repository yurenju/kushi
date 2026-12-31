/** What becomes of images dragged in from the computer, beside the pointer: whether they are converted to WebP (轉成 WebP). */
import { becomesWebp } from "@kushi/core/core/images/index.ts";
import type { WindowPoint } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { noteImagesMessages } from "./note-images.messages.ts";

/** Beside the pointer, below what the system draws there. */
const ASIDE = 14;
/** From the window's edges. */
const MARGIN = 8;

/** Whether some of what is dragged may be an image that can be converted: a browser may not tell of what type it is yet. */
export const mayBecomeWebp = (dragged: DataTransfer | null): boolean => {
  const files = Array.from(dragged?.items ?? []).filter(({ kind }) => kind === "file");
  return (
    files.length === 0 ||
    files.some(
      ({ type }) =>
        !type.includes("/") ||
        // What Firefox calls any file.
        type === "application/x-moz-file" ||
        becomesWebp(type.replace("image/", "x.")),
    )
  );
};

export type DropHint = {
  /** Shows it at `point`; `asWebp` as Shift is held. */
  readonly show: (point: WindowPoint, asWebp: boolean) => void;
  readonly hide: () => void;
};

export const createDropHint = (): DropHint => {
  let hint: HTMLElement | undefined;
  let isAsWebp: boolean | undefined;

  const write = (box: HTMLElement, asWebp: boolean) => {
    const what = document.createElement("b");
    what.textContent = t(asWebp ? noteImagesMessages.asWebp : noteImagesMessages.asIs);
    const other = document.createElement("span");
    other.append(
      t.compose<Node | string, never, "key">(
        (pieces) => {
          const all = document.createDocumentFragment();
          all.append(...pieces);
          return all;
        },
        asWebp ? noteImagesMessages.letGoOfShift : noteImagesMessages.holdShift,
        {
          key: (name) => {
            const key = document.createElement("kbd");
            key.append(name);
            return key;
          },
        },
      ),
    );
    box.replaceChildren(what, other);
    box.toggleAttribute("data-webp", asWebp);
  };

  return {
    show: ({ x, y }, asWebp) => {
      if (hint === undefined) {
        hint = document.createElement("div");
        hint.className = "drop-hint";
        // Only what is dragged with a pointer has it.
        hint.setAttribute("aria-hidden", "true");
        document.body.append(hint);
      }
      if (asWebp !== isAsWebp) write(hint, asWebp);
      isAsWebp = asWebp;
      const { offsetWidth, offsetHeight } = hint;
      const left = Math.min(x + ASIDE, window.innerWidth - offsetWidth - MARGIN);
      // Over the pointer where there is no room below.
      const isLow = y + ASIDE + offsetHeight + MARGIN > window.innerHeight;
      const top = isLow ? y - ASIDE - offsetHeight : y + ASIDE;
      hint.style.translate = `${Math.max(left, MARGIN)}px ${top}px`;
    },
    hide: () => {
      hint?.remove();
      hint = undefined;
      isAsWebp = undefined;
    },
  };
};
