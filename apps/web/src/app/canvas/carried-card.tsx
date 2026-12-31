/** The card (卡片) of a file on its way onto a canvas (白板) from the sidebar: as large as it will be, where it would be let go. */
import { useLayoutEffect, useRef } from "react";
import { type CanvasState, nameSize, rectToScreen } from "@kushi/core/core/canvas/index.ts";
import { nameOf } from "@kushi/core/core/vault/index.ts";
import { FileName } from "../vault/file-name.tsx";
import { useFileTitle } from "./card-label.ts";

/**
 * It lies over the whole window, the sidebar too, and follows the pointer
 * with nothing on the canvas drawn again.
 */
export const CarriedCard = (props: {
  readonly state: CanvasState;
  readonly pane: HTMLElement | null;
}) => {
  const { state, pane } = props;
  const { preview, view, detail } = state;
  const adds = preview?.adds;
  const title = useFileTitle(adds?.file);
  const shown = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown.current === null || pane === null || adds === undefined) return;
    const { left, top } = pane.getBoundingClientRect();
    const { x, y } = rectToScreen(view, adds.rect);
    shown.current.style.transform = `translate(${left + x}px, ${top + y}px) scale(${view.zoom})`;
  }, [adds, view, pane]);
  if (adds === undefined) return null;
  const { width, height } = adds.rect;
  return (
    <div
      ref={shown}
      className="canvas-carried"
      data-accepted={preview?.accepted}
      style={{ "--zoom": view.zoom, "--name-size": nameSize(view.zoom) }}
      aria-hidden="true"
    >
      <div className="canvas-card" style={{ width, height, "--card-height": height }}>
        {detail === "content" ? (
          <div className="canvas-card-body">
            <p className="canvas-card-title">{title ?? <FileName name={nameOf(adds.file)} />}</p>
          </div>
        ) : (
          <p className="canvas-card-name">{title ?? <FileName name={nameOf(adds.file)} />}</p>
        )}
      </div>
    </div>
  );
};
