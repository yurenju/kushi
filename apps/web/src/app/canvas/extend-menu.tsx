/** What an edge (連線) let go on empty canvas (白板) goes to: the menu that asks, and the place of the new card meanwhile (Canvas in docs/design-system.md). */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  type CanvasState,
  type Extending,
  toScreen,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { commandMenuTitle } from "../shell/command-title.ts";
import { type MenuPoint, PointMenu } from "../shell/point-menu.tsx";
import { canvasMessages } from "./canvas.messages.ts";

/** How far from the pointer it opens, in pixels: the end of the line stays in sight, and no item is under the pointer yet. */
const ASIDE = 10;

/** The edge let go, while the menu asks what it goes to; undefined before that and once it is chosen. */
export const askedOf = ({ extending }: CanvasState): Extending | undefined =>
  extending?.settled === false ? extending : undefined;

/** Mounted for as long as it asks: it goes when what it asks of does. */
export const ExtendMenu = (props: {
  readonly asked: Extending;
  readonly view: View;
  readonly pane: RefObject<HTMLElement | null>;
  /** The item of this kind of card has the focus, or the mouse. */
  readonly onPoint: (adds: Extending["adds"]) => void;
  readonly choose: Readonly<Record<Extending["adds"], () => void>>;
  readonly onClose: () => void;
  readonly giveFocusBack: () => void;
}) => {
  const { asked, view, pane, onPoint, choose, giveFocusBack } = props;
  const around = useRef<HTMLDivElement>(null);
  // It stays put while the canvas is moved under it.
  const [at] = useState((): MenuPoint => {
    const box = (pane.current ?? panic("the canvas is not on screen")).getBoundingClientRect();
    const { x, y } = toScreen(view, asked.to);
    return { x: box.x + x + ASIDE, y: box.y + y + ASIDE };
  });

  // Open within the release that asks for it, the browser would take that for a press outside, and close it.
  const [released, setReleased] = useState(false);
  useEffect(() => {
    const later = setTimeout(() => setReleased(true));
    return () => clearTimeout(later);
  }, []);

  useLayoutEffect(() => {
    const element = around.current;
    return () => {
      const { activeElement } = document;
      // Not from another menu that a press opened in its place.
      if (activeElement === document.body || element?.contains(activeElement) === true) {
        giveFocusBack();
      }
    };
  }, [giveFocusBack]);

  return (
    <div ref={around}>
      <PointMenu
        at={released ? at : undefined}
        label={t(canvasMessages.canvas)}
        groups={[
          [
            {
              label: commandMenuTitle("addTextCard"),
              onPoint: () => onPoint("text"),
              choose: choose.text,
            },
            {
              label: commandMenuTitle("addNote"),
              onPoint: () => onPoint("file"),
              choose: choose.file,
            },
          ],
        ]}
        onClose={props.onClose}
      />
    </div>
  );
};
