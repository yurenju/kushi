/** How an image shown enlarged (放大) is zoomed and moved: as large as fits at first, never smaller, and never off to where there is none of it. */

/** From the middle of the screen it is shown on, or from that of the image, in pixels. */
type Point = { readonly x: number; readonly y: number };
type Size = { readonly width: number; readonly height: number };

/** How many times as large as it fits, and how far its middle is from that of the screen. */
export type Zoom = Point & { readonly scale: number };

export const WHOLE: Zoom = { scale: 1, x: 0, y: 0 };

/** However small the image is, it can be made this many times as large. */
const LARGEST = 4;

/** `image` as large as it fits on `screen`. */
export const fitted = (image: Size, screen: Size): Size => {
  const share = Math.min(screen.width / image.width, screen.height / image.height);
  return { width: image.width * share, height: image.height * share };
};

/** `zoom` with no more blank beside the image than there has to be. */
const within = ({ scale, x, y }: Zoom, image: Size, screen: Size): Zoom => {
  const fits = fitted(image, screen);
  const reach = (at: number, length: number, room: number) => {
    const most = Math.max(0, (length * scale - room) / 2);
    return Math.min(most, Math.max(-most, at));
  };
  return {
    scale,
    x: reach(x, fits.width, screen.width),
    y: reach(y, fits.height, screen.height),
  };
};

/** Where the fingers are: the middle of them, and how far the two are apart; 0 for one. */
export type Hold = Point & { readonly apart: number };

export const holdOf = ([a, b]: readonly Point[]): Hold | undefined => {
  if (a === undefined) return undefined;
  if (b === undefined) return { x: a.x, y: a.y, apart: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
};

/** `zoom` once the fingers went `from` one hold `to` another: what was under them still is, as far as it goes. */
export const heldAlong = (zoom: Zoom, from: Hold, to: Hold, image: Size, screen: Size): Zoom => {
  const largest = Math.max(LARGEST, image.width / fitted(image, screen).width);
  const asked = from.apart > 0 && to.apart > 0 ? (zoom.scale * to.apart) / from.apart : zoom.scale;
  const scale = Math.min(largest, Math.max(1, asked));
  const times = scale / zoom.scale;
  return within(
    { scale, x: to.x - (from.x - zoom.x) * times, y: to.y - (from.y - zoom.y) * times },
    image,
    screen,
  );
};
