/** What drawing an edge (連線) on a canvas (白板) takes: the dots and ends to drag from, and the line on its way. */
import {
  type CanvasState,
  type Dot,
  dotsShown,
  type EdgeHandle,
  handlesShown,
  nodeById,
  type Point,
  type Rect,
  rectToScreen,
  type Side,
  toScreen,
} from "@kushi/core/core/canvas/index.ts";
import { EdgeLine } from "./canvas-edges.tsx";

/** Over the pane, the same size at every zoom. The model says what a press takes hold of, not the browser. */
const DotView = ({ handle }: { readonly handle: Dot | EdgeHandle }) => (
  <span
    className="canvas-dot"
    style={{ left: handle.at.x, top: handle.at.y }}
    data-dot-of={"node" in handle ? handle.node : handle.edge}
    data-dot={"node" in handle ? handle.side : handle.end}
  />
);

/** The dots around a card or a group, and the ends of the edge selected. */
export const EdgeHandles = ({ state }: { readonly state: CanvasState }) => (
  <div aria-hidden="true">
    {[...dotsShown(state), ...handlesShown(state)].map((handle) => (
      <DotView
        key={"node" in handle ? `${handle.node} ${handle.side}` : `${handle.edge} ${handle.end}`}
        handle={handle}
      />
    ))}
  </div>
);

const middleOf = ({ x, y, width, height }: Rect, side: Side): Point => ({
  x: side === "left" ? x : side === "right" ? x + width : x + width / 2,
  y: side === "top" ? y : side === "bottom" ? y + height : y + height / 2,
});

/** The edge being drawn, or taken elsewhere, on the canvas's layer. */
export const EdgeOnItsWay = ({ state }: { readonly state: CanvasState }) => {
  const { preview } = state;
  if (preview?.line === undefined) return null;
  return (
    <svg className="canvas-edges canvas-edge-drawing" width="1" height="1" aria-hidden="true">
      <g className="canvas-edge" data-drawing={preview.ids[0]}>
        <EdgeLine path={preview.line.path} />
      </g>
    </svg>
  );
};

/** The card or the group the edge would join, and at which side, over the pane. */
export const EdgeTarget = ({
  state: { preview, canvas, view },
}: {
  readonly state: CanvasState;
}) => {
  const node = preview?.target === undefined ? undefined : nodeById(canvas, preview.target);
  const side = preview?.line?.side;
  if (node === undefined || side === undefined) return null;
  const { x, y, width, height } = rectToScreen(view, node.rect);
  const joined = toScreen(view, middleOf(node.rect, side));
  return (
    <div aria-hidden="true">
      <div
        className="canvas-target"
        style={{ left: x, top: y, width, height }}
        data-target={node.id}
        data-joins={side}
      />
      <span className="canvas-dot" style={{ left: joined.x, top: joined.y }} />
    </div>
  );
};
