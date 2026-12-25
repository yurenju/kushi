/** The edges (連線) of a canvas (白板): lines with arrows, and their texts. */
import { memo } from "react";
import {
  type Canvas,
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
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";
import { cardLabel } from "./card-label.ts";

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
    return isCard(node) ? cardLabel(node) : node.label;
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

/** The line of an edge, with its arrows. */
export const EdgeLine = ({ path }: { readonly path: EdgePath }) => (
  <>
    <path className="canvas-edge-line" d={curve(path)} />
    {path.startArrow !== undefined && (
      <path className="canvas-edge-arrow" data-end="from" d={shape(path.startArrow)} />
    )}
    {path.endArrow !== undefined && (
      <path className="canvas-edge-arrow" data-end="to" d={shape(path.endArrow)} />
    )}
  </>
);

type EdgeViewProps = {
  readonly drawn: DrawnEdge;
  readonly selected: boolean;
  /** Whether an end of it is on its way elsewhere, where another line is drawn. */
  readonly dragged: boolean;
};

const EdgeView = memo(({ drawn, selected, dragged }: EdgeViewProps) => {
  const { edge, path, from, to } = drawn;
  return (
    <g
      className="canvas-edge"
      style={colorStyle(edge.color)}
      role="img"
      tabIndex={-1}
      aria-label={
        edge.label === ""
          ? t(canvasMessages.connects, { from, to })
          : t(canvasMessages.connectsWithText, { from, to, text: edge.label })
      }
      aria-description={selected ? t(canvasMessages.selected) : undefined}
      data-selected={selected}
      data-dragged={dragged}
      data-edge={edge.id}
      data-from={edge.from.node}
      data-to={edge.to.node}
    >
      {/* Seen where it is selected or has the focus. */}
      <path className="canvas-edge-halo" d={curve(path)} />
      <EdgeLine path={path} />
    </g>
  );
});

/** `edges`, the ones in sight; their texts too, unless it is zoomed out too far to read them. */
export const EdgesView = memo(
  ({
    edges,
    labels,
    selected,
    dragged,
    labelled,
  }: {
    readonly edges: readonly DrawnEdge[];
    readonly labels: boolean;
    readonly selected: ReadonlySet<string>;
    readonly dragged: ReadonlySet<string>;
    /** The one whose text is being written. */
    readonly labelled: string | undefined;
  }) => (
    <>
      <svg className="canvas-edges" width="1" height="1">
        {edges.map((drawn) => (
          <EdgeView
            key={drawn.edge.id}
            drawn={drawn}
            selected={selected.has(drawn.edge.id)}
            dragged={dragged.has(drawn.edge.id)}
          />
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
                data-covered={edge.id === labelled}
              >
                {edge.label}
              </p>
            ),
        )}
    </>
  ),
);
