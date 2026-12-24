/** The edges (連線) of a canvas (白板): lines with arrows, and their texts. */
import { memo, useMemo } from "react";
import {
  type Canvas,
  cardName,
  type Edge,
  type EdgePath,
  edgePath,
  isCard,
  nodeById,
  type Point,
} from "@kushi/core/core/canvas/index.ts";
import { colorStyle } from "./canvas-card.tsx";

const at = ({ x, y }: Point): string => `${x} ${y}`;

const curve = ({ start, controls: [a, b], end }: EdgePath): string =>
  `M ${at(start)} C ${at(a)} ${at(b)} ${at(end)}`;

const shape = (corners: readonly Point[]): string => `M ${corners.map(at).join(" L ")} Z`;

/** An edge with where it runs and what is at its ends. */
type Drawn = {
  readonly edge: Edge;
  readonly path: EdgePath;
  readonly from: string;
  readonly to: string;
};

const drawnEdges = (canvas: Canvas): readonly Drawn[] => {
  const nameOf = (id: string) => {
    const node = nodeById(canvas, id);
    if (node === undefined) return "";
    return isCard(node) ? cardName(node) : node.label;
  };
  return canvas.edges.flatMap((edge) => {
    const from = nodeById(canvas, edge.from.node);
    const to = nodeById(canvas, edge.to.node);
    if (from === undefined || to === undefined) return [];
    const path = edgePath(edge, from.rect, to.rect);
    return [{ edge, path, from: nameOf(edge.from.node), to: nameOf(edge.to.node) }];
  });
};

export const EdgesView = memo(({ canvas }: { readonly canvas: Canvas }) => {
  const drawn = useMemo(() => drawnEdges(canvas), [canvas]);
  return (
    <>
      <svg className="canvas-edges" width="1" height="1">
        {drawn.map(({ edge, path, from, to }) => (
          <g
            key={edge.id}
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
        ))}
      </svg>
      {drawn.map(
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
  );
});
