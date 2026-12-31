/** The context menu of a canvas (白板): of what is selected, or of empty canvas, where something can be added. */
import {
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useRef,
  useState,
} from "react";
import {
  canAdd,
  type CanvasState,
  edgeById,
  nodeById,
  type Point,
  thingAt,
  toCanvas,
} from "@kushi/core/core/canvas/index.ts";
import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { platform } from "../../editor/view/index.ts";
import { leavePage } from "../shell/leave-page.ts";
import {
  type MenuItem,
  type MenuPoint,
  PointMenu,
  useMenuOnRelease,
} from "../shell/point-menu.tsx";
import { ADDING_COMMANDS } from "./add-button.tsx";
import type { CanvasAction } from "./canvas-actions.tsx";
import { type ClientPoint, namedAt, nodeOf } from "./canvas-input.ts";
import type { CanvasStore } from "@kushi/core/workflows/canvas/canvas-store.ts";
import type { CardWriting } from "./card-writing.ts";
import type { SelectionActions } from "./selection-actions.ts";
import { commandMenuTitle } from "../shell/command-title.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** What a screen reader calls the menu of what is selected. */
const selectedKind = ({ canvas, selected }: CanvasState): string =>
  selected.every((id) => edgeById(canvas, id) !== undefined)
    ? t(canvasMessages.connection)
    : selected.every((id) => nodeById(canvas, id)?.kind === "group")
      ? t(canvasMessages.group)
      : t(canvasMessages.card);

export type CanvasMenu = {
  /** For the `contextmenu` events of the pane. */
  readonly onContextMenu: (event: MouseEvent) => void;
  /** A key was pressed on the pane, or a button: what the next menu is asked for with. */
  readonly pressed: (by: "key" | "pointer") => void;
  /** Opens the menu of what is selected, for the keyboard: beside its toolbar, or in the middle of the canvas. */
  readonly openForSelection: () => void;
  readonly menu: ReactNode;
};

export const useCanvasMenu = (options: {
  readonly state: CanvasState;
  readonly store: CanvasStore;
  readonly writing: CardWriting;
  readonly pane: RefObject<HTMLElement | null>;
  readonly pointAt: (event: ClientPoint) => Point;
  readonly selection: Pick<SelectionActions, "actions" | "choices" | "choose" | "color" | "arrows">;
  /** Whether `target` is in what is being written in: its menu is the browser's. */
  readonly isWritten: (target: EventTarget) => boolean;
  /** What each command that adds something does at a canvas point. */
  readonly putAt: Readonly<Record<(typeof ADDING_COMMANDS)[number], (at: Point) => void>>;
  /** It closed with nothing chosen, or with an item that gives the focus back. */
  readonly onClose: () => void;
}): CanvasMenu => {
  const { state, store, writing, pane, pointAt, putAt } = options;
  const { actions, choices, choose, color, arrows } = options.selection;
  /** Where it is open, and for what: what is selected, or the canvas point under it. */
  const [menuAt, setMenuAt] = useState<MenuPoint & { readonly adds?: Point }>();
  const onRelease = useMenuOnRelease();
  /** Whether a key was the last thing pressed here, and no button: browsers do not say it alike of the menu asked for. */
  const lastByKey = useRef(false);

  const openForSelection = useCallback(
    () =>
      leavePage(() => {
        writing.finish();
        const frame = pane.current?.parentElement;
        const bar = frame?.querySelector(".canvas-toolbar")?.getBoundingClientRect();
        const box = (frame ?? panic("the canvas is not on screen")).getBoundingClientRect();
        setMenuAt(
          bar === undefined || bar.width === 0
            ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
            : { x: bar.x, y: bar.bottom },
        );
      }),
    [writing, pane],
  );

  const adds = menuAt?.adds;
  const menuItem = (action: CanvasAction): MenuItem => ({
    label: action.label,
    shortcut: action.command && shortcutLabel(action.command, platform()),
    choose: () => choose(action),
  });
  const groups =
    adds !== undefined
      ? [
          ADDING_COMMANDS.map((command): MenuItem => ({
            label: commandMenuTitle(command),
            choose: () => putAt[command](adds),
          })),
        ]
      : [
          ...actions.slice(0, -1).map((group) => group.map(menuItem)),
          choices.colors.map(({ label, color: to, chosen }): MenuItem => ({
            label,
            checked: chosen,
            refocus: true,
            choose: () => color(to),
          })),
          choices.arrows.map(({ label, arrows: to, chosen }): MenuItem => ({
            label,
            checked: chosen,
            refocus: true,
            choose: () => arrows(to),
          })),
          // Taking it away comes last.
          ...actions.slice(-1).map((group) => group.map(menuItem)),
        ];

  return {
    onContextMenu: (event) => {
      // Another button in the middle of a drag: that goes on.
      if (store.state().gesture.kind !== "idle") {
        event.preventDefault();
        return;
      }
      // Where nothing is edited, too, it is the browser's.
      if (state.allowed === "none" || options.isWritten(event.target)) return;
      // The key for it says no point: it is for what has the focus, or else what is selected.
      const id = lastByKey.current
        ? (nodeOf(event.target) ?? store.state().selected[0])
        : thingAt(store.state(), pointAt(event), namedAt(event.target));
      if (id === undefined && !canAdd(state)) return;
      event.preventDefault();
      const { clientX: x, clientY: y } = event;
      onRelease(event.buttons, () => {
        if (id === undefined) {
          const under = toCanvas(store.state().view, pointAt({ clientX: x, clientY: y }));
          setMenuAt({ x, y, adds: under });
          return;
        }
        if (!store.state().selected.includes(id)) store.send({ type: "select", ids: [id] });
        setMenuAt({ x, y });
      });
    },
    pressed: (by) => {
      lastByKey.current = by === "key";
    },
    openForSelection,
    menu: (
      <PointMenu
        at={menuAt}
        label={adds === undefined ? selectedKind(state) : t(canvasMessages.canvas)}
        groups={groups}
        onClose={options.onClose}
      />
    ),
  };
};
