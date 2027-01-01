/**
 * How what is around a text being read on a phone (閱讀) goes away as the
 * person scrolls down it, and comes back as they scroll up a little: the
 * amounts, in pixels, apart from who listens to the scrolling.
 */

/** How far down, or up, before that is meant: less is a finger resting. */
const MEANT = 10;
/** Within this of the top or of the end, it is there. */
const NEAR_EDGE = 24;

/** Where a page is scrolled to. */
export type Scrolled = {
  readonly top: number;
  /** As far as it can go; 0 for a page that fits. */
  readonly end: number;
};

export type ScrolledAway = {
  readonly away: boolean;
  /** Where the scrolling the other way began: the highest point since it came back, or the lowest since it went. */
  readonly turnedAt: number;
};

/** As a page opens, or is shown again, at `top`. */
export const notAway = (top: number): ScrolledAway => ({ away: false, turnedAt: top });

/** `last`, once the person scrolled the page to `to`. */
export const scrolledBy = (last: ScrolledAway, to: Scrolled): ScrolledAway => {
  const { top, end } = to;
  // A page that springs back from past its edge is at the edge.
  if (top < NEAR_EDGE || top > end - NEAR_EDGE) return notAway(top);
  if (last.away) {
    const lowest = Math.max(last.turnedAt, top);
    return lowest - top > MEANT ? notAway(top) : { away: true, turnedAt: lowest };
  }
  const highest = Math.min(last.turnedAt, top);
  return top - highest > MEANT ? { away: true, turnedAt: top } : { away: false, turnedAt: highest };
};
