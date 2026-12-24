/**
 * An open canvas (白板) on screen. It decides nothing: it tells the state
 * machine (`stepCanvas`, through `createCanvasStore`) what the browser says
 * and draws the state it comes to (ADR 0022).
 */
import {
  type FocusEvent,
  type KeyboardEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import {
  type Canvas,
  type CanvasKey,
  type CanvasNode,
  type CanvasState,
  cardById,
  type Card,
  cardName,
  type DetailLevel,
  type HeldKeys,
  isCard,
  nameSize,
  nextNode,
  type Point,
  rectToScreen,
  shownArea,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import {
  type CommandName,
  commandTitle,
  holdsCommandKey,
  shortcutLabel,
} from "@kushi/core/core/keyboard/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { isShortcut, platform } from "../../editor/view/index.ts";
import { MinusIcon, PlusIcon } from "../icons.tsx";
import { useOfferCommands } from "../shell/commands.ts";
import { leavePage } from "../shell/leave-page.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useCapabilities, useVault } from "../vault/vault-context.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { CardBlocks, CardView, GroupNames, GroupView } from "./canvas-card.tsx";
import { EdgesView } from "./canvas-edges.tsx";
import { showPane } from "./canvas-on-screen.ts";
import { CanvasReadsContext, createCanvasReads } from "./canvas-reads.ts";
import { type CanvasStore, createCanvasStore } from "./canvas-store.ts";
import { FindCard } from "./find-card.tsx";
import { createDrawnPart, type DrawnPart } from "./drawn-part.ts";

/**
 * What is drawn of the canvas, where it lies on it. Moving and zooming only
 * moves the layer it is on, until something comes near or goes.
 */
const CanvasContents = memo(
  (props: {
    readonly canvas: Canvas;
    readonly part: DrawnPart;
    readonly selected: readonly string[];
    readonly detail: DetailLevel;
  }) => {
    const { canvas, part, selected, detail } = props;
    // Lines lie on the groups at the bottom and under the cards.
    const under = useMemo(() => {
      const firstCard = canvas.nodes.findIndex(isCard);
      return new Set(firstCard === -1 ? canvas.nodes : canvas.nodes.slice(0, firstCard));
    }, [canvas]);
    const draw = (nodes: readonly CanvasNode[]): ReactNode =>
      nodes.map((node) =>
        isCard(node) ? (
          <CardView
            key={node.id}
            card={node}
            selected={selected.includes(node.id)}
            detail={detail}
          />
        ) : (
          <GroupView key={node.id} group={node} label={detail !== "blocks"} />
        ),
      );
    return (
      <>
        {draw(part.nodes.filter((node) => under.has(node)))}
        <EdgesView edges={part.edges} labels={detail === "content"} />
        {detail === "blocks" && <CardBlocks canvas={canvas} />}
        {draw(part.nodes.filter((node) => !under.has(node)))}
        {detail === "blocks" && <GroupNames groups={part.nodes.filter((node) => !isCard(node))} />}
      </>
    );
  },
);

/** The most a name takes across, as the styles have it, to keep it in the pane. */
const TIP_WIDTH = 280;

/**
 * The name of a card that is a block of colour: the one the mouse rests on,
 * beside the pointer, or else the one with the focus, under it.
 */
const NameTip = ({ state, focused }: { state: CanvasState; focused: string | undefined }) => {
  const { canvas, hovered, detail, view, size, flight, gesture } = state;
  if (detail !== "blocks" || flight !== undefined || gesture.kind !== "idle") return null;
  const id = hovered?.card ?? focused;
  const card = id === undefined ? undefined : cardById(canvas, id);
  if (card === undefined) return null;
  const { x, y, height } = rectToScreen(view, card.rect);
  // The pointer covers what is below and right of it.
  const at =
    hovered === undefined
      ? { x, y: y + height + 6 }
      : { x: hovered.at.x + 14, y: hovered.at.y + 16 };
  return (
    <p
      className="canvas-name-tip"
      style={{
        left: Math.max(0, Math.min(at.x, size.width - TIP_WIDTH)),
        top: Math.max(0, Math.min(at.y, size.height - 40)),
      }}
      aria-hidden="true"
    >
      {cardName(card)}
    </p>
  );
};

/** The keys that move and choose, by `KeyboardEvent.key`; the zooming ones are registered shortcuts. */
const KEYS: Readonly<Partial<Record<string, CanvasKey>>> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Escape: "escape",
  Enter: "open",
  " ": "select",
};

const ZOOM_COMMANDS = [
  ["zoomOut", "zoomOut"],
  ["zoomIn", "zoomIn"],
  ["zoomToFit", "fit"],
] as const satisfies readonly (readonly [CommandName, CanvasKey])[];

type Modified = {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
};

const heldIn = (event: Modified): HeldKeys => ({
  command: holdsCommandKey(event, platform()),
  shift: event.shiftKey,
  alt: event.altKey,
});

const keyOf = (event: KeyboardEvent): CanvasKey | undefined => {
  for (const [command, key] of ZOOM_COMMANDS) {
    if (isShortcut(command, event.nativeEvent)) return key;
  }
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return undefined;
  return KEYS[event.key];
};

const WHEEL_UNITS = ["pixel", "line", "page"] as const;

/** The id of the card or the group `target` is in, if it is in one. */
const nodeOf = (target: EventTarget | null): string | undefined => {
  const node =
    target instanceof Element ? target.closest<HTMLElement>("[data-card], [data-group]") : null;
  return node?.dataset["card"] ?? node?.dataset["group"];
};

/** The id of the card `target` is in, if it is in one. */
const cardOf = (target: EventTarget | null): string | undefined => {
  const card = target instanceof Element ? target.closest<HTMLElement>("[data-card]") : null;
  return card?.dataset["card"];
};

/** The card `target` is in when its content is larger than it. */
const scrollableAt = (target: EventTarget | null): string | undefined => {
  const body = target instanceof Element ? target.closest(".canvas-card-body") : null;
  return body !== null && body.scrollHeight > body.clientHeight ? cardOf(target) : undefined;
};

/** Listens for the wheel on `pane`, taking it from the page: React's own listener could not. */
const useWheel = (
  pane: HTMLElement | null,
  store: CanvasStore,
  pointAt: (e: ClientPoint) => Point,
) => {
  const onWheel = useEffectEvent((event: WheelEvent) => {
    const held = heldIn(event);
    const { asks } = store.send({
      type: "wheel",
      at: pointAt(event),
      dx: event.deltaX,
      dy: event.deltaY,
      unit: WHEEL_UNITS[event.deltaMode] ?? "pixel",
      // A trackpad's pinch comes as a wheel with Ctrl held, on Apple platforms too.
      held: { ...held, command: held.command || event.ctrlKey },
      scrollable: scrollableAt(event.target),
      time: event.timeStamp,
    });
    const leftToCard = asks !== undefined && "scroll" in asks;
    if (!leftToCard) event.preventDefault();
  });
  useEffect(() => {
    if (pane === null) return undefined;
    const listener = (event: WheelEvent) => onWheel(event);
    pane.addEventListener("wheel", listener, { passive: false });
    return () => pane.removeEventListener("wheel", listener);
  }, [pane]);
};

type ClientPoint = { readonly clientX: number; readonly clientY: number };

export const CanvasPane = (props: {
  /** What a screen reader calls it. */
  readonly name: string;
  readonly canvas: Canvas;
  /** Where the person last was on it. */
  readonly place: View | undefined;
  /** The view changed. */
  readonly onView: (view: View) => void;
  /** Opens what a card shows, where Kushi can. */
  readonly onOpen: (card: Card) => void;
}) => {
  const { canvas, onView } = props;
  const vault = useVault();
  const capabilities = useCapabilities();
  const listing = useVaultListing();
  const comingBack = useComingBack();
  const { clock, openNotes } = useSaving();
  const [{ store, reads, partOf }] = useState(() => {
    const opened = createCanvasStore(canvas, props.place);
    return {
      store: opened,
      reads: createCanvasReads({
        vault,
        capabilities,
        listing,
        openNotes,
        comingBack,
        clock,
        store: opened,
      }),
      partOf: createDrawnPart(),
    };
  });
  const state = useSyncExternalStore(store.subscribe, store.state);
  /** The card or the group with the keyboard focus. */
  const [focused, setFocused] = useState<string>();
  const { view, gesture } = state;
  const pane = useRef<HTMLDivElement>(null);
  const [element, setElement] = useState<HTMLElement | null>(null);

  const pointAt = useCallback(({ clientX, clientY }: ClientPoint): Point => {
    const box = (pane.current ?? panic("the canvas is not on screen")).getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  }, []);

  // Before the first paint, which is then of the right part of the canvas.
  useLayoutEffect(() => {
    const shown = pane.current;
    if (shown === null) return undefined;
    setElement(shown);
    const measure = () => store.measured({ width: shown.clientWidth, height: shown.clientHeight });
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(shown);
    const stopReading = reads.start();
    const forget = showPane({ element: shown, store, drawing: reads.drawing });
    return () => {
      stopReading();
      resized.disconnect();
      forget();
      store.stop();
    };
  }, [store, reads]);

  useEffect(() => {
    if (store.state().canvas !== canvas) store.send({ type: "canvas", canvas });
  }, [store, canvas]);

  // On its way the view is nowhere the person stopped.
  const { flight, size } = state;
  useEffect(() => {
    if (flight === undefined && size.width > 0) onView(view);
  }, [flight, size.width, view, onView]);

  useEffect(() => {
    const cancel = () => void store.send({ type: "cancel" });
    window.addEventListener("blur", cancel);
    return () => window.removeEventListener("blur", cancel);
  }, [store]);

  useWheel(element, store, pointAt);

  const act = (key: CanvasKey, card: string | undefined, event: Modified) =>
    openAsked(
      store.send({ type: "key", key, card, time: performance.now(), held: heldIn(event) }).asks,
    );

  const openAsked = (asks: ReturnType<CanvasStore["send"]>["asks"]) => {
    if (asks === undefined || !("open" in asks)) return;
    const card = cardById(store.state().canvas, asks.open);
    if (card !== undefined) props.onOpen(card);
  };

  const pointer = (event: PointerEvent) => ({
    pointer: event.pointerId,
    at: pointAt(event),
    time: event.timeStamp,
    held: heldIn(event),
  });

  /** Puts the focus on `id`, a card or a group. */
  const focusOn = (id: string) => {
    // Drawn first, wherever it is; its focus then brings it into sight.
    flushSync(() => setFocused(id));
    Array.from(pane.current?.querySelectorAll<HTMLElement>("[data-card], [data-group]") ?? [])
      .find((node) => nodeOf(node) === id)
      ?.focus({ preventScroll: true });
  };

  /** Tab goes over all that lies on the canvas, though only what is near is drawn; false at either end, where it leaves. */
  const focusNext = (from: string | undefined, step: 1 | -1): boolean => {
    const now = store.state();
    const next = nextNode(now.canvas, shownArea(now.view, now.size), from, step);
    if (next === undefined) return false;
    focusOn(next.id);
    return true;
  };

  /** Whether 找卡片 is open. */
  const [finding, setFinding] = useState(false);
  const findBox = useRef<HTMLInputElement>(null);
  const openFind = useCallback(
    () =>
      leavePage(() => {
        // The focus goes there within the press, or an iPhone shows no keyboard.
        flushSync(() => setFinding(true));
        findBox.current?.focus();
        findBox.current?.select();
      }),
    [],
  );
  const closeFind = useCallback(() => setFinding(false), []);
  const focusPane = useCallback(() => pane.current?.focus({ preventScroll: true }), []);
  const hasNodes = state.canvas.nodes.length > 0;
  useOfferCommands(
    useMemo(() => (hasNodes ? { findCard: openFind } : undefined), [hasNodes, openFind]),
  );
  // Emptied elsewhere, there is nothing left to find.
  if (finding && !hasNodes) setFinding(false);

  /** Goes to what was found, a card selected, with the focus on it: Enter then opens it. */
  const goTo = (id: string) => {
    store.send({ type: "goTo", node: id, time: performance.now() });
    focusOn(id);
    setFinding(false);
  };

  return (
    <div className="canvas-frame">
      <div
        ref={pane}
        className="canvas-pane"
        role="region"
        aria-label={`白板「${props.name}」`}
        tabIndex={0}
        data-gesture={gesture.kind}
        data-detail={state.detail}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          // From here on its events come here, wherever it goes, until it is let go or taken away.
          event.currentTarget.setPointerCapture(event.pointerId);
          store.send({ type: "down", touch: event.pointerType === "touch", ...pointer(event) });
        }}
        onPointerMove={(event) => {
          store.send({ type: "move", ...pointer(event) });
          if (event.pointerType !== "touch") store.send({ type: "hover", at: pointAt(event) });
        }}
        onPointerLeave={() => void store.send({ type: "hover", at: undefined })}
        onPointerUp={(event) => {
          if (event.button === 0) openAsked(store.send({ type: "up", ...pointer(event) }).asks);
        }}
        onPointerCancel={(event) => void store.send({ type: "cancel", pointer: event.pointerId })}
        onLostPointerCapture={(event) =>
          void store.send({ type: "cancel", pointer: event.pointerId })
        }
        // The browser's own drag would take the pointer away.
        onDragStart={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const step = event.shiftKey ? -1 : 1;
            if (focusNext(nodeOf(event.target), step)) event.preventDefault();
            return;
          }
          const key = keyOf(event);
          if (key === undefined) return;
          event.preventDefault();
          act(key, cardOf(event.target), event);
        }}
        onFocus={(event: FocusEvent<HTMLElement>) => {
          const { target } = event;
          const id = target.dataset["card"] ?? target.dataset["group"];
          setFocused(nodeOf(target));
          // A press does not move what is pressed from under the pointer.
          if (id !== undefined && target.matches(":focus-visible")) {
            store.send({ type: "focus", node: id });
          }
        }}
        onBlur={(event) => {
          // It keeps the focus while the window has none.
          if (document.activeElement !== event.target) setFocused(undefined);
        }}
      >
        <div
          className="canvas-layer"
          style={{
            "--zoom": view.zoom,
            "--name-size": `${nameSize(view.zoom)}px`,
            transform: `scale(${view.zoom}) translate(${-view.x}px, ${-view.y}px)`,
          }}
        >
          <CanvasReadsContext value={reads}>
            <CanvasContents
              canvas={state.canvas}
              part={partOf(state, focused)}
              selected={state.selected}
              detail={state.detail}
            />
          </CanvasReadsContext>
        </div>
      </div>
      <NameTip state={state} focused={focused} />
      {state.canvas.nodes.length === 0 && <p className="canvas-empty">這個白板還是空的。</p>}
      {finding && (
        <FindCard
          canvas={state.canvas}
          box={findBox}
          onChoose={goTo}
          onClose={closeFind}
          giveFocusBack={focusPane}
        />
      )}
      <div className="canvas-zoom" role="toolbar" aria-label="縮放">
        <ZoomButton command="zoomOut" onPress={(event) => act("zoomOut", undefined, event)}>
          <MinusIcon />
        </ZoomButton>
        <output className="canvas-zoom-level" aria-label="比例">
          {`${percent(view.zoom)}%`}
        </output>
        <ZoomButton command="zoomIn" onPress={(event) => act("zoomIn", undefined, event)}>
          <PlusIcon />
        </ZoomButton>
        <ZoomButton command="zoomToFit" onPress={(event) => act("fit", undefined, event)}>
          看全部
        </ZoomButton>
      </div>
    </div>
  );
};

/** One decimal below 10%, where a whole one more or less is a lot. */
const percent = (zoom: number): number => {
  const whole = zoom * 100;
  return whole < 10 ? Math.round(whole * 10) / 10 : Math.round(whole);
};

/** A button of the zoom bar, named as its command is, without 「白板：」. */
const ZoomButton = (props: {
  readonly command: CommandName;
  readonly onPress: (event: Modified) => void;
  readonly children: ReactNode;
}) => {
  const name = commandTitle(props.command).replace("白板：", "");
  return (
    <button
      type="button"
      className="canvas-zoom-button"
      aria-label={name}
      title={`${name}（${shortcutLabel(props.command, platform())}）`}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  );
};
