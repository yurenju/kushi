/** Lists that come up beside a box as it is typed in, over the page. */

/** Which side of the line typed in a list is on. */
export type Side = "under" | "over";

/** The least room, in px, for a list to stay on its side: a few rows. */
const LEAST = 160;

/**
 * Puts `list`, a popover, under a line of text at `x`, or over it where there
 * is more room, within what a phone's keyboard leaves; on `kept`, when it is
 * to stay on that side and has room there still. The room it has there is in its `--room`, and what is
 * left between the two is its `--gap`. Returns the side it is on.
 */
export const placeBeside = (
  list: HTMLElement,
  { x, top, bottom }: { readonly x: number; readonly top: number; readonly bottom: number },
  kept?: Side,
): Side => {
  const viewport = window.visualViewport;
  const start = viewport?.offsetTop ?? 0;
  const end = start + (viewport?.height ?? document.documentElement.clientHeight);
  const gap = Number.parseFloat(getComputedStyle(list).getPropertyValue("--gap")) || 0;
  const [over, under] = [top - start - 2 * gap, end - bottom - 2 * gap];
  list.style.removeProperty("--room");
  // As high as it ends up: one on its way there is not yet, and only what is important wins over that.
  list.style.setProperty("height", "auto", "important");
  const height = list.offsetHeight;
  list.style.removeProperty("height");
  const staysOn = (side: Side) => (side === "under" ? under : over) >= Math.min(height, LEAST);
  const side =
    kept !== undefined && staysOn(kept)
      ? kept
      : height <= under || under >= over
        ? "under"
        : "over";
  const most = Math.max(0, side === "under" ? under : over);
  list.style.setProperty("--room", `${most}px`);
  const room = document.documentElement.clientWidth - list.offsetWidth - gap;
  list.style.insetInlineStart = `${Math.max(gap, Math.min(x, room))}px`;
  list.style.insetBlockStart = `${side === "under" ? bottom + gap : top - gap - Math.min(height, most)}px`;
  return side;
};

/** Calls `place` whenever something but `list` scrolls, or the keyboard comes or goes; returns a function that stops it. */
export const onPlaceChange = (list: HTMLElement | null, place: () => void): (() => void) => {
  const viewport = window.visualViewport;
  const onScroll = ({ target }: Event) => {
    if (!(target instanceof Node && list?.contains(target) === true)) place();
  };
  document.addEventListener("scroll", onScroll, { capture: true, passive: true });
  viewport?.addEventListener("resize", place);
  viewport?.addEventListener("scroll", place);
  return () => {
    document.removeEventListener("scroll", onScroll, { capture: true });
    viewport?.removeEventListener("resize", place);
    viewport?.removeEventListener("scroll", place);
  };
};
