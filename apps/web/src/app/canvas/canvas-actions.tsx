/**
 * What can be done with what is selected on a canvas (白板), listed once for
 * both places that offer it: the toolbar above it, and its context menu.
 */
import { useLayoutEffect, useRef } from "react";
import {
  boundsOf,
  type CanvasState,
  isDragging,
  nodeById,
  rectToScreen,
  touches,
} from "@kushi/core/core/canvas/index.ts";
import { type CommandName, shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";

export type CanvasAction = {
  /** What it does, which the pane carries out. */
  readonly does: "open" | "write" | "remove";
  readonly label: string;
  /** The command that does the same, for its shortcut to be shown. */
  readonly command?: CommandName;
};

/**
 * What can be done with what is selected in `state`, the groups of the menu
 * in order: nothing where the canvas is only looked at, nor while a card is
 * written in. `main`: what a double click does with the only card selected.
 */
export const actionsFor = (
  { selected, allowed, writing }: CanvasState,
  main: "open" | "write" | undefined,
): readonly (readonly CanvasAction[])[] => {
  if (selected.length === 0 || allowed === "none" || writing !== undefined) return [];
  return [
    main === undefined ? [] : [{ does: main, label: main === "open" ? "打開" : "編輯" }],
    [{ does: "remove", label: "從白板移除", command: "removeFromCanvas" }],
  ];
};

/** The room between the toolbar and what is selected, and the edges of the pane. */
const GAP = 10;

/** Where a toolbar of this size goes: above what is selected, under it when there is no room, and always within the pane. */
const placeFor = (state: CanvasState, width: number, height: number) => {
  const { canvas, selected, view, size } = state;
  const chosen = new Set(selected);
  const bounds = boundsOf(canvas.nodes.filter(({ id }) => chosen.has(id)).map(({ rect }) => rect));
  if (bounds === undefined) return undefined;
  const box = rectToScreen(view, bounds);
  if (!touches(box, { x: 0, y: 0, ...size })) return undefined;
  const above = box.y - GAP - height;
  const under = box.y + box.height + GAP;
  const y = above >= GAP ? above : under + height + GAP <= size.height ? under : GAP;
  const x = box.x + box.width / 2 - width / 2;
  return { x: Math.max(GAP, Math.min(x, size.width - width - GAP)), y };
};

/**
 * The toolbar above what is selected (Canvas in docs/design-system.md). It
 * is away during a drag and while the view is on its way somewhere.
 */
export const CanvasToolbar = (props: {
  readonly state: CanvasState;
  readonly actions: readonly CanvasAction[];
  readonly onChoose: (action: CanvasAction) => void;
}) => {
  const { state, actions } = props;
  const bar = useRef<HTMLDivElement>(null);
  const away = isDragging(state.gesture) || state.flight !== undefined;
  useLayoutEffect(() => {
    const element = bar.current;
    if (element === null) return;
    const at = placeFor(state, element.offsetWidth, element.offsetHeight);
    element.style.visibility = at === undefined ? "hidden" : "visible";
    if (at === undefined) return;
    element.style.translate = `${Math.round(at.x)}px ${Math.round(at.y)}px`;
  }, [state]);
  if (actions.length === 0 || away) return null;
  return (
    <div ref={bar} className="canvas-toolbar" role="toolbar" aria-label="選取的東西">
      {actions.map((action) => {
        const { label, command } = action;
        return (
          <button
            key={label}
            type="button"
            className="canvas-toolbar-button"
            title={
              command === undefined
                ? undefined
                : `${label}（${shortcutLabel(command, platform())}）`
            }
            onClick={() => props.onChoose(action)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
};

/** Whether the only thing selected is a card, and which. */
export const onlyCard = ({ canvas, selected }: CanvasState) => {
  const [id, ...others] = selected;
  const node = id === undefined || others.length > 0 ? undefined : nodeById(canvas, id);
  return node === undefined || node.kind === "group" ? undefined : node;
};
