/**
 * What can be done with what is selected on a canvas (白板), listed once for
 * both places that offer it: the toolbar above it, and its context menu.
 */
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import {
  type Arrows,
  arrowsIn,
  boundsOf,
  type CanvasColor,
  type CanvasState,
  colorsOf,
  connection,
  dotsShown,
  edgesAt,
  groupAround,
  isDragging,
  isWriting,
  nodeById,
  partsOf,
  placedEdges,
  pointsAlong,
  type Rect,
  reconnection,
  rectToScreen,
  toScreen,
  touches,
} from "@kushi/core/core/canvas/index.ts";
import { type CommandName, shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";
import { colorStyle } from "./canvas-card.tsx";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

export type CanvasAction = {
  /** What it does, which the pane carries out. */
  readonly does:
    | "open"
    | "openBeside"
    | "write"
    | "label"
    | "connect"
    | "group"
    | "moveStart"
    | "moveEnd"
    | "selectEdge"
    | "remove";
  readonly label: string;
  /** The command that does the same, for its shortcut to be shown. */
  readonly command?: CommandName;
  /** Only in the menu: there for the keyboard, as a mouse has a shorter way. */
  readonly inMenuOnly?: boolean;
};

/** Whether what is selected can be changed as one likes, and not only made less. */
const isChangeable = (state: CanvasState): boolean =>
  state.selected.length > 0 && state.allowed === "all" && !isWriting(state);

/**
 * What can be done with what is selected in `state`, the groups of the menu
 * in order: nothing where the canvas is only looked at, nor while something
 * is written. `main`: what a double click does with the only card selected.
 */
export const actionsFor = (
  state: CanvasState,
  main: "open" | "write" | undefined,
  /** Whether what it opens can be opened in a pane (窗格) on the right too. */
  opensBeside: boolean,
): readonly (readonly CanvasAction[])[] => {
  const { canvas, selected, allowed } = state;
  if (selected.length === 0 || allowed === "none" || isWriting(state)) {
    return [];
  }
  const first: CanvasAction[] =
    main === undefined
      ? []
      : [{ does: main, label: t(main === "open" ? canvasMessages.open : canvasMessages.write) }];
  if (main === "open" && opensBeside) {
    first.push({ does: "openBeside", label: t(canvasMessages.openBeside), inMenuOnly: true });
  }
  const second: CanvasAction[] = [];
  if (isChangeable(state)) {
    const [id = "", ...others] = selected;
    const isOne = others.length === 0;
    if (isOne && nodeById(canvas, id)?.kind === "group") {
      first.push({ does: "label", label: t(canvasMessages.rename) });
    } else if (isOne && nodeById(canvas, id) === undefined) {
      first.push({ does: "label", label: t(canvasMessages.editText) });
    }
    if (connection(canvas, selected, "") !== undefined) {
      second.push({ does: "connect", label: t(canvasMessages.connect) });
    }
    if (groupAround(canvas, selected, "") !== undefined) {
      second.push({ does: "group", label: t(canvasMessages.makeGroup) });
    }
    if (reconnection(canvas, selected, "from") !== undefined) {
      second.push({ does: "moveStart", label: t(canvasMessages.startHere) });
      second.push({ does: "moveEnd", label: t(canvasMessages.endHere) });
    }
  }
  const [only = "", ...more] = selected;
  if (more.length === 0 && edgesAt(canvas, only).length > 0) {
    second.push({
      does: "selectEdge",
      label: t(canvasMessages.selectConnection),
      inMenuOnly: true,
    });
  }
  const remove = t(canvasMessages.remove);
  return [first, second, [{ does: "remove", label: remove, command: "removeFromCanvas" }]];
};

type ColorChoice = {
  readonly label: string;
  /** Undefined for none. */
  readonly color: CanvasColor | undefined;
  readonly chosen: boolean;
};

type ArrowsChoice = {
  readonly label: string;
  readonly arrows: Arrows;
  readonly chosen: boolean;
};

/** The colours of the canvas file format, by the names the styles have them look like (tokens.css). */
const COLORS: readonly { readonly color: CanvasColor | undefined; readonly label: Message }[] = [
  { color: undefined, label: canvasMessages.noColor },
  { color: "1", label: canvasMessages.red },
  { color: "2", label: canvasMessages.orange },
  { color: "3", label: canvasMessages.yellow },
  { color: "4", label: canvasMessages.green },
  { color: "5", label: canvasMessages.cyan },
  { color: "6", label: canvasMessages.purple },
];

const ARROWS: readonly { readonly arrows: Arrows; readonly label: Message }[] = [
  { arrows: "none", label: canvasMessages.noArrows },
  { arrows: "one", label: canvasMessages.oneArrow },
  { arrows: "both", label: canvasMessages.bothArrows },
];

export type CanvasChoices = {
  readonly colors: readonly ColorChoice[];
  readonly arrows: readonly ArrowsChoice[];
};

/** The colours what is selected can have, and the arrows when only edges are; what all of it has now is `chosen`. */
export const choicesFor = (state: CanvasState): CanvasChoices => {
  if (!isChangeable(state)) return { colors: [], arrows: [] };
  const { canvas, selected } = state;
  const [now, ...others] = colorsOf(canvas, selected);
  const isAll = others.length === 0;
  // One of the file's own is there too, or nothing would say what it has.
  const own =
    isAll && now?.startsWith("#") === true ? [{ color: now, label: canvasMessages.ownColor }] : [];
  const arrows = arrowsIn(canvas, selected);
  return {
    colors: [...COLORS, ...own].map(({ color, label }) => ({
      color,
      label: t(label),
      chosen: isAll && color === now,
    })),
    arrows:
      arrows === undefined
        ? []
        : ARROWS.map((each) => ({
            arrows: each.arrows,
            label: t(each.label),
            chosen: each.arrows === arrows,
          })),
  };
};

/** The room between the toolbar and what is selected, and the edges of the pane. */
const GAP = 10;
/** The same where dots are around it. */
const GAP_BY_DOTS = 28;

/** The part of the edge `id` the toolbar goes by, on the screen: its middle, or else what is in sight nearest to it. */
const placeOnEdge = ({ canvas, view, size }: CanvasState, id: string): Rect | undefined => {
  const path = placedEdges(canvas).get(id)?.path;
  if (path === undefined) return undefined;
  const middle = toScreen(view, path.middle);
  const away = ({ x, y }: { readonly x: number; readonly y: number }) =>
    Math.hypot(x - middle.x, y - middle.y);
  const [nearest = middle] = pointsAlong(path, 24)
    .map((at) => toScreen(view, at))
    .filter(({ x, y }) => x >= 0 && y >= 0 && x <= size.width && y <= size.height)
    .toSorted((a, b) => away(a) - away(b));
  // As high as a line of its text.
  return { x: nearest.x, y: nearest.y - 12, width: 0, height: 24 };
};

/** Where what is selected is on the screen, as one box; an edge counts only without a card. */
const boxOf = (state: CanvasState): Rect | undefined => {
  const { nodes, edges } = partsOf(state.canvas, state.selected);
  const bounds = boundsOf(nodes.map(({ rect }) => rect));
  return bounds === undefined
    ? boundsOf(edges.flatMap(({ id }) => placeOnEdge(state, id) ?? []))
    : rectToScreen(state.view, bounds);
};

/** Where a toolbar of this size goes: above what is selected, under it when there is no room, and always within the pane. */
const placeFor = (state: CanvasState, width: number, height: number) => {
  const { size } = state;
  const box = boxOf(state);
  if (box === undefined || !touches(box, { x: 0, y: 0, ...size })) return undefined;
  const [only] = state.selected;
  const gap = dotsShown(state).some(({ node }) => node === only) ? GAP_BY_DOTS : GAP;
  const above = box.y - gap - height;
  const under = box.y + box.height + gap;
  const y = above >= GAP ? above : under + height + GAP <= size.height ? under : GAP;
  const x = box.x + box.width / 2 - width / 2;
  return { x: Math.max(GAP, Math.min(x, size.width - width - GAP)), y };
};

/** A line with an arrow at the ends `arrows` says. */
const ArrowsIcon = ({ arrows }: { readonly arrows: Arrows }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor">
    <path
      d={`M2 8h12${arrows === "none" ? "" : "M10.5 4.5 14 8l-3.5 3.5"}${arrows === "both" ? "M5.5 4.5 2 8l3.5 3.5" : ""}`}
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

/** A press leaves the focus, and with it the keys, where it was on the canvas. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

/** One of a few buttons of which one at most is chosen, said by its icon. */
const ChoiceButton = (props: {
  readonly label: string;
  readonly chosen: boolean;
  readonly onChoose: (event: MouseEvent) => void;
  readonly children: ReactNode;
}) => (
  <button
    type="button"
    className="canvas-toolbar-button canvas-toolbar-choice"
    aria-label={props.label}
    aria-pressed={props.chosen}
    title={props.label}
    onMouseDown={keepFocus}
    onClick={props.onChoose}
  >
    {props.children}
  </button>
);

/**
 * The toolbar above what is selected (Canvas in docs/design-system.md). It
 * is away during a drag and while the view is on its way somewhere.
 */
export const CanvasToolbar = (props: {
  readonly state: CanvasState;
  readonly actions: readonly CanvasAction[];
  readonly choices: CanvasChoices;
  readonly onChoose: (action: CanvasAction) => void;
  readonly onColor: (color: CanvasColor | undefined) => void;
  readonly onArrows: (arrows: Arrows) => void;
  /** The focus belongs on the canvas, where it is not there already: a button was pressed that is no way elsewhere. */
  readonly onPressed: () => void;
}) => {
  const { state, choices } = props;
  /** With the keys the focus stays on the button, for the next one; `detail` counts the clicks of a pointer. */
  const pressed = ({ detail }: MouseEvent) => {
    if (detail > 0) props.onPressed();
  };
  const actions = props.actions.filter(({ inMenuOnly }) => inMenuOnly !== true);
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
  const button = (action: CanvasAction) => {
    const { label, command } = action;
    return (
      <button
        key={label}
        type="button"
        className="canvas-toolbar-button"
        title={
          command === undefined
            ? undefined
            : t(canvasMessages.withShortcut, {
                label,
                shortcut: shortcutLabel(command, platform()),
              })
        }
        onClick={() => props.onChoose(action)}
      >
        {label}
      </button>
    );
  };
  return (
    <div ref={bar} className="canvas-toolbar" role="toolbar" aria-label={t(canvasMessages.toolbar)}>
      {actions.filter(({ does }) => does !== "remove").map(button)}
      {choices.colors.length > 0 && (
        <div
          className="canvas-toolbar-choices"
          role="group"
          aria-label={t(canvasMessages.color)}
          data-chooses="color"
        >
          {choices.colors.map(({ label, color, chosen }) => (
            <ChoiceButton
              key={label}
              label={label}
              chosen={chosen}
              onChoose={(event) => {
                props.onColor(color);
                pressed(event);
              }}
            >
              <span
                className="canvas-swatch"
                data-color={color ?? "none"}
                style={colorStyle(color)}
              />
            </ChoiceButton>
          ))}
        </div>
      )}
      {choices.arrows.length > 0 && (
        <div
          className="canvas-toolbar-choices"
          role="group"
          aria-label={t(canvasMessages.arrows)}
          data-chooses="arrows"
        >
          {choices.arrows.map(({ label, arrows, chosen }) => (
            <ChoiceButton
              key={label}
              label={label}
              chosen={chosen}
              onChoose={(event) => {
                props.onArrows(arrows);
                pressed(event);
              }}
            >
              <ArrowsIcon arrows={arrows} />
            </ChoiceButton>
          ))}
        </div>
      )}
      {actions.filter(({ does }) => does === "remove").map(button)}
    </div>
  );
};

/** Whether the only thing selected is a card, and which. */
export const onlyCard = ({ canvas, selected }: CanvasState) => {
  const [id, ...others] = selected;
  const node = id === undefined || others.length > 0 ? undefined : nodeById(canvas, id);
  return node === undefined || node.kind === "group" ? undefined : node;
};
