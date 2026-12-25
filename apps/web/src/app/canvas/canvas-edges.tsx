/** The edges (連線) of a canvas (白板): lines with arrows, and their texts. */
import { memo } from "react";
import {
  type Canvas,
  cardName,
  type Edge,
  type EdgePath,
  edgePath,
  isCard,
  labelArea,
  nodeById,
  type Point,
  type Rect,
} from "@kushi/core/core/canvas/index.ts";
import { colorStyle } from "./canvas-card.tsx";

const at = ({ x, y }: Point): string => `${x} ${y}`;

export const curve = ({ start, controls: [a, b], end }: EdgePath): string =>
  `M ${at(start)} C ${at(a)} ${at(b)} ${at(end)}`;

const shape = (corners: readonly Point[]): string => `M ${corners.map(at).join(" L ")} Z`;

/** An edge with where it runs and what is at its ends; the same object for as long as the canvas is. */
export type DrawnEdge = {
  readonly edge: Edge;
  readonly path: EdgePath;
  /** The area its text takes, when it has one. */
  readonly label: Rect | undefined;
  readonly from: string;
  readonly to: string;
};

/** The edges of `canvas`; of `before`, those drawn of a canvas before, the same object where the edge and what it is between are the same. */
export const drawnEdges = (
  canvas: Canvas,
  before?: { readonly canvas: Canvas; readonly edges: readonly DrawnEdge[] },
): readonly DrawnEdge[] => {
  const last = new Map(before?.edges.map((drawn) => [drawn.edge, drawn]));
  const nameOf = (id: string) => {
    const node = nodeById(canvas, id);
    if (node === undefined) return "";
    return isCard(node) ? cardName(node) : node.label;
  };
  return canvas.edges.flatMap((edge) => {
    const from = nodeById(canvas, edge.from.node);
    const to = nodeById(canvas, edge.to.node);
    if (from === undefined || to === undefined) return [];
    const drawn = last.get(edge);
    if (
      drawn !== undefined &&
      before !== undefined &&
      nodeById(before.canvas, from.id) === from &&
      nodeById(before.canvas, to.id) === to
    ) {
      return [drawn];
    }
    const path = edgePath(edge, from.rect, to.rect);
    return [
      {
        edge,
        path,
        label: labelArea(edge.label, path.middle),
        from: nameOf(edge.from.node),
        to: nameOf(edge.to.node),
      },
    ];
  });
};

const EdgeView = memo(({ drawn }: { readonly drawn: DrawnEdge }) => {
  const { edge, path, from, to } = drawn;
  return (
    <g
      className="canvas-edge"
      style={colorStyle(edge.color)}
      role="img"
      aria-label={`從「${from}」到「${to}」的連線${edge.label === "" ? "" : `：${edge.label}`}`}
      data-edge={edge.id}
      data-from={edge.from.node}
      data-to={edge.to.node}
    >
      <path className="canvas-edge-line" d={curve(path)} />
      {path.startArrow !== undefined && (
        <path className="canvas-edge-arrow" data-end="from" d={shape(path.startArrow)} />
      )}
      {path.endArrow !== undefined && (
        <path className="canvas-edge-arrow" data-end="to" d={shape(path.endArrow)} />
      )}
    </g>
  );
});

/** `edges`, the ones in sight; their texts too, unless it is zoomed out too far to read them. */
export const EdgesView = memo(
  ({ edges, labels }: { readonly edges: readonly DrawnEdge[]; readonly labels: boolean }) => (
    <>
      <svg className="canvas-edges" width="1" height="1">
        {edges.map((drawn) => (
          <EdgeView key={drawn.edge.id} drawn={drawn} />
        ))}
      </svg>
      {labels &&
        edges.map(
          ({ edge, path }) =>
            edge.label !== "" && (
              <p
                key={edge.id}
                className="canvas-edge-label"
                style={{ left: path.middle.x, top: path.middle.y, ...colorStyle(edge.color) }}
                // The edge itself says it.
                aria-hidden="true"
                data-label-of={edge.id}
              >
                {edge.label}
              </p>
            ),
        )}
    </>
  ),
);
