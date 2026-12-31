/** What the toolbar, the context menu and the commands do with what is selected on a canvas (白板): what `canvas-actions.tsx` lists, done. */
import { useCallback } from "react";
import {
  arrowing,
  type Arrows,
  canAdd,
  type CanvasColor,
  type CanvasEdit,
  type CanvasState,
  type Card,
  coloring,
  connection,
  edgeById,
  edgesAt,
  type Group,
  groupAround,
  labellingStep,
  reconnection,
} from "@kushi/core/core/canvas/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import {
  actionsFor,
  type CanvasAction,
  type CanvasChoices,
  choicesFor,
  onlyCard,
} from "./canvas-actions.tsx";
import type { CanvasFocus } from "./canvas-focus.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";
import type { CardWriting } from "./card-writing.ts";
import { newId } from "./new-id.ts";

/** How to open what a card shows, or with `beside` how to in a pane (窗格) on the right; undefined where Kushi cannot. */
export type OpensCard = (card: Card, beside?: boolean) => (() => void) | undefined;

export type SelectionActions = {
  /** What can be done now, the groups of the menu in order. */
  readonly actions: readonly (readonly CanvasAction[])[];
  readonly choices: CanvasChoices;
  readonly choose: (action: CanvasAction) => void;
  readonly color: (to: CanvasColor | undefined) => void;
  readonly arrows: (to: Arrows) => void;
  /** Makes an edge between the two cards selected; undefined unless two are. */
  readonly connectSelected: (() => void) | undefined;
  /** Makes a group around what is selected; undefined where none can be. */
  readonly groupSelected: (() => void) | undefined;
  /** Adds the group `group`, to be named at once: as one step, whether it is or not. */
  readonly addGroupNamed: (group: Group) => void;
};

export const useSelectionActions = (options: {
  readonly state: CanvasState;
  readonly store: CanvasStore;
  readonly writing: CardWriting;
  readonly focus: Pick<CanvasFocus, "focusOn" | "focusPane" | "goOverEdgesOf">;
  readonly opens: OpensCard;
  /** Opens what `card` shows, or has it written in. */
  readonly openCard: (card: Card) => void;
  /** Has the text of an edge or the name of a group written. */
  readonly writeLabel: (id: string) => void;
  /** Takes what is selected off the canvas. */
  readonly remove: () => void;
}): SelectionActions => {
  const { state, store, writing, opens, openCard, writeLabel, remove } = options;
  const { focusOn, focusPane, goOverEdgesOf } = options.focus;

  const addGroupNamed = useCallback(
    (group: Group) => {
      writing.finish();
      store.send({
        type: "edit",
        edits: [{ type: "addNode", node: group }],
        select: [group.id],
        repeated: { of: labellingStep(group.id), time: 0 },
      });
      writeLabel(group.id);
    },
    [store, writing, writeLabel],
  );
  const connectSelected = useCallback(() => {
    writing.finish();
    const { canvas, selected } = store.state();
    const edge = connection(canvas, selected, newId());
    if (edge === undefined) return;
    store.send({ type: "edit", edits: [{ type: "addEdge", edge }], select: [edge.id] });
    focusOn(edge.id);
  }, [store, writing, focusOn]);
  const groupSelected = useCallback(() => {
    writing.finish();
    const { canvas, selected } = store.state();
    const group = groupAround(canvas, selected, newId());
    if (group !== undefined) addGroupNamed(group);
  }, [store, writing, addGroupNamed]);

  const change = (edits: readonly CanvasEdit[] | undefined) => {
    if (edits !== undefined && edits.length > 0) store.send({ type: "edit", edits });
    // The button pressed may have gone, and the focus with it.
    if (document.activeElement === document.body) focusPane();
  };
  const reconnect = (end: "from" | "to") => {
    const { canvas, selected } = store.state();
    const elsewhere = reconnection(canvas, selected, end);
    const edge = selected.find((id) => edgeById(canvas, id) !== undefined);
    if (elsewhere === undefined || edge === undefined) return;
    store.send({ type: "edit", edits: [elsewhere], select: [edge] });
    focusOn(edge);
  };
  /** Selects the first edge of `node`, with the focus on it: Tab goes over the others. */
  const selectEdgeOf = (node: string) => {
    const [edge] = edgesAt(store.state().canvas, node);
    if (edge === undefined) return;
    goOverEdgesOf(node);
    store.send({ type: "select", ids: [edge.id] });
    store.send({ type: "focus", node: edge.id });
    focusOn(edge.id);
  };

  const { canvas, selected } = state;
  const mayAdd = canAdd(state);
  const card = onlyCard(state);
  const main =
    card?.kind === "text"
      ? "write"
      : card !== undefined && opens(card) !== undefined
        ? "open"
        : undefined;
  return {
    actions: actionsFor(state, main, card !== undefined && opens(card, true) !== undefined),
    choices: choicesFor(state),
    choose: ({ does }) => {
      const [only = ""] = store.state().selected;
      switch (does) {
        case "label":
          writeLabel(only);
          return;
        case "connect":
          connectSelected();
          return;
        case "group":
          groupSelected();
          return;
        case "moveStart":
          reconnect("from");
          return;
        case "moveEnd":
          reconnect("to");
          return;
        case "selectEdge":
          selectEdgeOf(only);
          return;
        case "open":
        case "write":
          if (card !== undefined) openCard(card);
          return;
        case "openBeside":
          if (card !== undefined) opens(card, true)?.();
          return;
        case "remove":
          remove();
          return;
        default:
          unreachable(does);
      }
    },
    color: (to) => change(coloring(store.state().canvas, store.state().selected, to)),
    arrows: (to) => change(arrowing(store.state().canvas, store.state().selected, to)),
    connectSelected:
      mayAdd && connection(canvas, selected, "") !== undefined ? connectSelected : undefined,
    groupSelected:
      mayAdd && groupAround(canvas, selected, "") !== undefined ? groupSelected : undefined,
    addGroupNamed,
  };
};
