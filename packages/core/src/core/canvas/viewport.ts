/**
 * The view of a canvas: which part of it the pane (the area it is shown
 * in) shows, and how large. Screen points count from the pane's top left
 * corner; `toClient` in the app adds where the pane is in the window.
 */
import { centerOf, type Point, type Rect, type Size } from "./geometry.ts";

export type View = {
  /** The canvas point at the pane's top left corner. */
  readonly x: number;
  readonly y: number;
  /** How many screen pixels a canvas pixel takes. */
  readonly zoom: number;
};

/** How far out and in the person can zoom. Fitting a very large canvas on a phone goes further out. */
export const MIN_ZOOM = 0.01;
export const MAX_ZOOM = 2;

export const toScreen = (view: View, point: Point): Point => ({
  x: (point.x - view.x) * view.zoom,
  y: (point.y - view.y) * view.zoom,
});

export const toCanvas = (view: View, point: Point): Point => ({
  x: point.x / view.zoom + view.x,
  y: point.y / view.zoom + view.y,
});

export const rectToScreen = (view: View, { x, y, width, height }: Rect): Rect => ({
  ...toScreen(view, { x, y }),
  width: width * view.zoom,
  height: height * view.zoom,
});

/** The view at `zoom` with the canvas point `held` at the screen point `at`. */
export const viewHolding = (held: Point, at: Point, zoom: number): View => ({
  x: held.x - at.x / zoom,
  y: held.y - at.y / zoom,
  zoom,
});

/** `zoom` within the limits, for a view that is at `now`: one already past them goes no further. */
export const limitedZoom = (zoom: number, now: number): number =>
  Math.min(Math.max(MAX_ZOOM, now), Math.max(Math.min(MIN_ZOOM, now), zoom));

/** `view` zoomed by `factor`, within the limits, about the screen point `at`, which stays where it is. */
export const zoomAt = (view: View, at: Point, factor: number): View =>
  viewHolding(toCanvas(view, at), at, limitedZoom(view.zoom * factor, view.zoom));

/** `view` moved over the canvas by `dx`, `dy` screen pixels. */
export const panBy = (view: View, dx: number, dy: number): View => ({
  x: view.x + dx / view.zoom,
  y: view.y + dy / view.zoom,
  zoom: view.zoom,
});

/** The part of the canvas a pane of `size` shows, and `margin` screen pixels around it. */
export const shownArea = (view: View, size: Size, margin = 0): Rect => ({
  x: view.x - margin / view.zoom,
  y: view.y - margin / view.zoom,
  width: (size.width + 2 * margin) / view.zoom,
  height: (size.height + 2 * margin) / view.zoom,
});

/** The view at `zoom` with the middle of `rect` in the middle of a pane of `size`. */
export const centeredOn = (rect: Rect, size: Size, zoom: number): View =>
  viewHolding(centerOf(rect), { x: size.width / 2, y: size.height / 2 }, zoom);

/** How much of the pane what is fitted may take: the rest is a margin around it. */
const FIT = 0.92;

/** The zoom at which `bounds` takes all a pane of `size` has for what is fitted. */
export const fittingZoom = (bounds: Rect, size: Size): number =>
  FIT * Math.min(size.width / Math.max(bounds.width, 1), size.height / Math.max(bounds.height, 1));

/** The view that shows all of `bounds` in the middle of a pane of `size`, never larger than life. */
export const fitView = (bounds: Rect | undefined, size: Size): View => {
  if (bounds === undefined || size.width <= 0 || size.height <= 0) return { x: 0, y: 0, zoom: 1 };
  return centeredOn(bounds, size, Math.min(1, fittingZoom(bounds, size)));
};

/** Whether a pane of `size` shows all of `rect`. */
export const showsAll = (view: View, size: Size, rect: Rect): boolean => {
  const { x, y, width, height } = rectToScreen(view, rect);
  return x >= 0 && y >= 0 && x + width <= size.width && y + height <= size.height;
};

/** `view` moved no further than it takes to show `rect`; its top left part when it is larger than the pane. */
export const revealing = (view: View, size: Size, rect: Rect, margin: number): View => {
  const shown = rectToScreen(view, rect);
  const move = (start: number, length: number, room: number): number => {
    const atEnd = start + length + margin - room;
    return start - margin < 0 || length + 2 * margin > room ? start - margin : Math.max(0, atEnd);
  };
  const inside = (start: number, length: number, room: number) =>
    start >= 0 && start + length <= room;
  return panBy(
    view,
    inside(shown.x, shown.width, size.width) ? 0 : move(shown.x, shown.width, size.width),
    inside(shown.y, shown.height, size.height) ? 0 : move(shown.y, shown.height, size.height),
  );
};

/**
 * The view `progress` (0 to 1) of the way from `from` to `to`: the zoom changes by equal factors, about the point both views
 * show at the same place, so nothing sways on the way.
 */
export const viewBetween = (from: View, to: View, progress: number): View => {
  if (progress >= 1) return to;
  const zoom = from.zoom * (to.zoom / from.zoom) ** progress;
  // How far along the corner is follows from the zoom; at an even zoom, from the progress.
  const nearlySame = Math.abs(to.zoom / from.zoom - 1) < 1e-6;
  const along = nearlySame ? progress : (1 / zoom - 1 / from.zoom) / (1 / to.zoom - 1 / from.zoom);
  return {
    x: from.x + (to.x - from.x) * along,
    y: from.y + (to.y - from.y) * along,
    zoom,
  };
};
