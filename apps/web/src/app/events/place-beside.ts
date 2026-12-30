type Box = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
};
type Size = { readonly width: number; readonly height: number };

/** The least there is between the card and the window's edges. */
const EDGE = 8;

/** Wider than this, what it is about fills the page, and the card goes under it, not beside it. */
const WIDE = 400;

/**
 * Where a card of `size` goes for what is at `anchor`, inside the `viewport`:
 * on its right, or on its left where that has no room; for a wide one, under
 * it, or over it. Where nothing has room, over part of it. Not CSS anchor
 * positioning, as the menus have: whether an event is wide enough for its card
 * to go under it, and a card over part of it but inside, are not said there.
 */
export const placeBeside = (
  anchor: Box,
  size: Size,
  viewport: Size,
): { readonly left: number; readonly top: number } => {
  const inside = (at: number, length: number, room: number) =>
    Math.max(EDGE, Math.min(at, room - length - EDGE));
  const left = (at: number) => inside(at, size.width, viewport.width);
  const top = (at: number) => inside(at, size.height, viewport.height);
  if (anchor.right - anchor.left > WIDE) {
    const [under, over] = [anchor.bottom + EDGE / 2, anchor.top - EDGE / 2 - size.height];
    return {
      left: left(anchor.left),
      top: top(top(under) === under || over < EDGE ? under : over),
    };
  }
  const [after, before] = [anchor.right + EDGE, anchor.left - EDGE - size.width];
  return {
    left: left(left(after) === after || before < EDGE ? after : before),
    top: top(anchor.top),
  };
};
