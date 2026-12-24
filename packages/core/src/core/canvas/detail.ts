/** How much a canvas (白板) shows of its cards, by how far out it is zoomed. */

/**
 * `content`, all a card shows; `names`, only what it is called; `blocks`,
 * a block of colour for each card, and the groups' names.
 */
export type DetailLevel = "content" | "names" | "blocks";

/** The zooms at which names take over from content, and blocks from names. */
const NAMES_BELOW = 0.45;
const BLOCKS_BELOW = 0.18;

/** How far past such a zoom, as a factor, it takes for a level already shown to change. */
const HOLD = 1.04;

/**
 * What cards show at `zoom`. Near where two levels meet, the one they show
 * `now` stays, so that a zoom resting there does not flicker between them.
 */
export const detailAt = (zoom: number, now?: DetailLevel): DetailLevel => {
  /** Whether what shows below `limit` shows; `shown`, whether it does now. */
  const below = (limit: number, shown: boolean): boolean =>
    zoom < (now === undefined ? limit : shown ? limit * HOLD : limit / HOLD);
  if (below(BLOCKS_BELOW, now === "blocks")) return "blocks";
  return below(NAMES_BELOW, now !== "content") ? "names" : "content";
};

/** How large names are written, in canvas pixels, and how small they may come to be on the screen. */
const NAME_SIZE = 36;
const SMALLEST_NAME = 11.5;

/**
 * How large to write a card's name when only names show, in canvas pixels:
 * large enough to read at `zoom`. It goes by whole steps, so that few of the
 * steps of a zoom lay the names out again.
 */
export const nameSize = (zoom: number): number =>
  Math.max(NAME_SIZE, Math.ceil(SMALLEST_NAME / zoom / 6) * 6);
