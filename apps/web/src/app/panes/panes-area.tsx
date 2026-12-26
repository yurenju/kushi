import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  inUse,
  type Line,
  type NodeId,
  type PaneLayout,
  panesOf,
  placesIn,
  resize,
  use as putInUse,
} from "@kushi/core/core/panes/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { focusOnce } from "../shell/page-focus.ts";
import { type SelectAgain, selectionIn } from "../shell/selection-in.ts";
import { WidthEdge } from "../shell/width-edge.tsx";
import { panesMessages } from "./panes.messages.ts";
import { usePaneLayout, usePanes } from "./panes.tsx";

/** What is in a pane's top bar and not of the pane: the sync status, 另外 n 格, and ✕, which closes a pane without using it. */
const APART = ".sync-status, .sync-details, .hidden-panes, .hidden-panes-menu, [data-apart]";
const isApart = (target: EventTarget): boolean =>
  target instanceof Element && target.closest(APART) !== null;

/** The pane of `panes` that `target` is in. */
const paneAround = (
  panes: ReadonlyMap<NodeId, HTMLElement>,
  target: EventTarget | null,
): NodeId | undefined =>
  target instanceof Node
    ? [...panes].find(([, element]) => element.contains(target))?.[0]
    : undefined;

/** The pane itself in its place, which has its name for a screen reader. */
const regionIn = (place: HTMLElement | undefined): HTMLElement | undefined =>
  place?.querySelector<HTMLElement>(":scope > .pane") ?? undefined;

/**
 * Has the pane someone goes to be the one in use, by a click or the focus;
 * and the focus go along when a command or a link has another in use:
 * back to where it was in there, or on the pane, for what is typed to be
 * where the commands go. From outside the panes the focus stays, but the
 * selection is never left in a pane that is not in use. Closing a pane, which
 * takes the focus with it, always leaves it in the one in use: with it on
 * nothing, an input method would write on the page where the selection is, and
 * the editor there would not know.
 */
const useFocusInPanes = (
  places: RefObject<ReadonlyMap<NodeId, HTMLElement>>,
  layout: PaneLayout,
) => {
  const used = inUse(layout).id;
  const panes = usePanes();
  /** Where the focus was last in each pane. */
  const left = useRef(
    new Map<NodeId, { element: HTMLElement; selectAgain: SelectAgain | undefined }>(),
  );
  /** The pane in use as the mouse went down: a press may have opened another one since. */
  const pressed = useRef(used);
  /** The panes there were as this last looked. */
  const there = useRef<readonly NodeId[]>([]);

  useEffect(() => {
    const around = (target: EventTarget | null) => paneAround(places.current, target);
    const goTo = (target: EventTarget | null) => {
      const id = around(target);
      if (id === undefined || target === null || isApart(target)) return;
      panes.change((last) => putInUse(last, id));
    };
    const onPointerDown = () => {
      pressed.current = inUse(panes.now()).id;
    };
    const onPress = ({ target, detail }: MouseEvent) => {
      if (detail === 0 || pressed.current === inUse(panes.now()).id) goTo(target);
    };
    const onFocusIn = ({ target }: FocusEvent) => goTo(target);
    const onFocusOut = ({ target }: FocusEvent) => {
      const id = around(target);
      if (id === undefined || !(target instanceof HTMLElement) || isApart(target)) return;
      if (target === regionIn(places.current.get(id))) return;
      left.current.set(id, { element: target, selectAgain: selectionIn(target) });
    };
    const options = { capture: true };
    document.addEventListener("pointerdown", onPointerDown, options);
    document.addEventListener("click", onPress, options);
    document.addEventListener("contextmenu", onPress, options);
    document.addEventListener("focusin", onFocusIn, options);
    document.addEventListener("focusout", onFocusOut, options);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, options);
      document.removeEventListener("click", onPress, options);
      document.removeEventListener("contextmenu", onPress, options);
      document.removeEventListener("focusin", onFocusIn, options);
      document.removeEventListener("focusout", onFocusOut, options);
    };
  }, [panes, places]);

  useEffect(() => {
    // What is typed can go where the selection is, wherever the focus is: Firefox does so.
    const selection = getSelection();
    const selected = paneAround(places.current, selection?.anchorNode ?? null);
    if (selected !== undefined && selected !== used) selection?.removeAllRanges();
    const now = panesOf(layout).map((pane) => pane.id);
    const closed = there.current.filter((id) => !now.includes(id));
    there.current = now;
    for (const id of closed) left.current.delete(id);
    const at = paneAround(places.current, document.activeElement);
    const pane = places.current.get(used);
    if ((at === undefined && closed.length === 0) || at === used || pane === undefined) return;
    const last = left.current.get(used);
    if (last !== undefined && pane.contains(last.element)) {
      last.element.focus({ preventScroll: true });
      last.selectAgain?.();
      if (document.activeElement === last.element) return;
    }
    const region = regionIn(pane);
    if (region !== undefined) focusOnce(region);
  }, [places, used, layout]);
};

/** Where a pane or a line is, for panes.css. */
type PlaceStyle = CSSProperties & {
  readonly [Name in "--x" | "--y" | "--width" | "--height"]?: string;
};
const percent = (part: number): string => `${part * 100}%`;

/**
 * The main area, divided into panes (窗格, AppShell in docs/design-system.md)
 * by the layout, with a line to drag between two side by side. Every pane
 * stays on the page as it is, whether there is room for it or not, so that
 * its editor goes on; the one element is only moved and sized.
 */
export const PanesArea = (props: {
  /** Another page, the phone layout's list, is in its place. */
  readonly covered: boolean;
  readonly area: RefObject<HTMLDivElement | null>;
  /** Each pane, by its ID; the same elements as long as they are to stay as they are, for a drag to draw none of them again. */
  readonly views: ReadonlyMap<NodeId, ReactNode>;
}) => {
  const { area, views } = props;
  const panes = usePanes();
  const { layout, hidden } = usePaneLayout();
  const used = inUse(layout).id;
  /** A line on its way, drawn here alone until it is let go of. */
  const [dragged, setDragged] = useState<{ readonly line: Line; readonly share: number }>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const elements = useRef(new Map<NodeId, HTMLElement>());
  useFocusInPanes(elements, layout);

  // Before the first paint, which has then only the panes there is room for.
  useLayoutEffect(() => {
    const element = area.current;
    if (element === null) return undefined;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setSize((last) =>
        last.width === width && last.height === height ? last : { width, height },
      );
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    const letGo = panes.laidOutIn(element);
    return () => {
      resized.disconnect();
      letGo();
    };
  }, [area, panes]);

  const drawn =
    dragged === undefined ? layout : resize(layout, dragged.line.at, dragged.share, size, hidden);
  const { panes: places, lines } = placesIn(drawn, hidden);
  /** The line right before the pane at `x`, `y`, whose room it is the start of. */
  const lineAt = (x: number, y: number) =>
    lines.find((line) => line.x === x && line.y === y && line.direction === "row");

  const edge = (line: Line) => {
    const width = Math.round(line.before * size.width);
    const both = line.both * size.width;
    const style: PlaceStyle = {
      "--x": percent(line.x),
      "--y": percent(line.y),
      "--height": percent(line.length),
    };
    return (
      <WidthEdge
        className="pane-edge"
        label={t(panesMessages.width)}
        width={width}
        min={line.leastBefore}
        max={Math.max(line.leastBefore, Math.round(both - line.leastAfter))}
        style={style}
        onResize={(to, dragging) => {
          const share = to / both;
          if (dragging) setDragged({ line, share });
          else panes.moveLine(line, share);
        }}
        onDragged={() => {
          if (dragged !== undefined) panes.moveLine(dragged.line, dragged.share);
          setDragged(undefined);
        }}
        onReset={() => panes.moveLine(line, 0.5)}
      />
    );
  };

  return (
    <div ref={area} className="panes" hidden={props.covered}>
      {panesOf(layout).map(({ id }) => {
        const place = places.get(id);
        const line = place === undefined || place.x === 0 ? undefined : lineAt(place.x, place.y);
        const style: PlaceStyle | undefined = place && {
          "--x": percent(place.x),
          "--y": percent(place.y),
          "--width": percent(place.width),
          "--height": percent(place.height),
        };
        return (
          <Fragment key={id}>
            {line !== undefined && edge(line)}
            <div
              ref={(element) => {
                if (element === null) return undefined;
                const { current } = elements;
                current.set(id, element);
                return () => void current.delete(id);
              }}
              className="pane-place"
              data-used={id === used}
              hidden={place === undefined}
              style={style}
            >
              {views.get(id)}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
};
