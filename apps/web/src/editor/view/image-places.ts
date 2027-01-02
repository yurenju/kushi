/** Which image of a note is where on screen, for what is done with it there (刪除圖片, 放大). */
import type { Embed, EmbedPlace } from "@kushi/core/editor/core/index.ts";
import {
  FIGURES_CLASS,
  LINE_CLASS,
  lineElementsOf,
  NOTE_EMBED_CONTENT_CLASS,
} from "./dom-position.ts";
import { embedOfFigure, FIGURE_CLASS } from "./render.ts";

/** An image of a note as it is drawn, or the box that stands for it. */
export type ImageOnScreen = {
  readonly embed: Embed;
  readonly place: EmbedPlace;
  /** Undefined while there is only a box. */
  readonly element: HTMLImageElement | undefined;
};

/** The image of the note drawn in `host` that `target` is on; undefined for none, or one of a note embedded in it, whose place is another. */
export const imageOnScreenAt = (host: HTMLElement, target: Element): ImageOnScreen | undefined => {
  const figure = target.closest(`.${FIGURE_CLASS}`);
  const figures = figure?.closest(`.${FIGURES_CLASS}`);
  if (figure == null || figures == null || !host.contains(figure)) return undefined;
  if (figure.closest(`.${NOTE_EMBED_CONTENT_CLASS}`) !== null) return undefined;
  // In a table they are in the cell; anywhere else right after the line.
  const row = figures.closest<HTMLElement>(`.${LINE_CLASS}`);
  const line = row ?? figures.previousElementSibling;
  const index = lineElementsOf(host).findIndex((each) => each === line);
  if (index === -1) return undefined;
  const ofLine = [...(row ?? figures).querySelectorAll(`.${FIGURE_CLASS}`)];
  return {
    embed: embedOfFigure(figure),
    place: { line: index, index: ofLine.indexOf(figure) },
    element: figure.querySelector("img") ?? undefined,
  };
};
