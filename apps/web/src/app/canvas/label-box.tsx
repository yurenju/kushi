/** The box the text of an edge (連線) or the name of a group (群組) is written in, where it stands on the canvas (白板). */
import { useLayoutEffect, useRef } from "react";
import {
  type CanvasState,
  centerOf,
  edgeById,
  type Labelling,
  nodeById,
  placedEdges,
} from "@kushi/core/core/canvas/index.ts";
import { colorStyle } from "./canvas-card.tsx";
import type { CardWriting } from "./card-writing.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** A text in a box as wide as it: the browser's own way (`field-sizing`) is not in Firefox yet. */
const Box = (props: {
  readonly labelling: Labelling;
  readonly isGroup: boolean;
  readonly writing: CardWriting;
}) => {
  const { writing } = props;
  const { id, text } = props.labelling;
  const around = useRef<HTMLDivElement>(null);
  useLayoutEffect(
    () => (around.current === null ? undefined : writing.mountLabel(around.current, id)),
    [writing, id],
  );
  const shared = {
    className: "canvas-label-text",
    "data-labels": id,
    // What is typed goes to the state machine, not through here.
    defaultValue: text,
    autoComplete: "off",
    "data-1p-ignore": true,
  };
  return (
    <div ref={around} className="canvas-label-size">
      {props.isGroup ? (
        <input
          {...shared}
          aria-label={t(canvasMessages.groupName)}
          placeholder={t(canvasMessages.groupName)}
          size={1}
        />
      ) : (
        <textarea
          {...shared}
          aria-label={t(canvasMessages.connectionText)}
          placeholder={t(canvasMessages.connectionText)}
          rows={1}
          cols={1}
        />
      )}
    </div>
  );
};

export const LabelBox = (props: { readonly state: CanvasState; readonly writing: CardWriting }) => {
  const { labelling, shown, detail } = props.state;
  if (labelling === undefined) return null;
  const { id } = labelling;
  const node = nodeById(shown, id);
  const middle =
    node === undefined
      ? placedEdges(shown).get(id)?.path.middle
      : detail === "blocks"
        ? centerOf(node.rect)
        : undefined;
  const at = middle ?? node?.rect;
  if (at === undefined) return null;
  return (
    <div
      className="canvas-label-box"
      style={{ left: at.x, top: at.y, ...colorStyle((node ?? edgeById(shown, id))?.color) }}
      data-centered={middle !== undefined}
    >
      <Box key={id} labelling={labelling} isGroup={node !== undefined} writing={props.writing} />
    </div>
  );
};
