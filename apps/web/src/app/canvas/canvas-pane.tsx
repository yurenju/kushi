/**
 * An open canvas (白板) on screen. It decides nothing: it tells the state
 * machine (`stepCanvas`, through `createCanvasStore`) what the browser says
 * and draws the state it comes to (ADR 0022).
 */
import {
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import {
  addingStep,
  type Canvas,
  type CanvasKey,
  type CanvasNode,
  type CanvasState,
  canAdd,
  canWrite,
  cardById,
  type Card,
  type DetailLevel,
  edgeTo,
  type EditingKey,
  FILE_CARD,
  type FileCard,
  type Grip,
  imageCardSize,
  isCard,
  nameSize,
  newFileCard,
  newGroup,
  newTextCard,
  nodeById,
  placedAside,
  placeOf,
  type Point,
  type Rect,
  rectAround,
  rectToScreen,
  resizedByKeys,
  toCanvas,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import { withTaskToggled } from "@kushi/core/editor/core/index.ts";
import { imageMimeTypeOf, type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { imageLoadButtonAt, isCompositionEvent } from "../../editor/view/index.ts";
import { MinusIcon, PlusIcon } from "../icons.tsx";
import { useNotices } from "../notice/notices.ts";
import { useOfferCommands } from "../shell/commands.ts";
import { leavePage } from "../shell/leave-page.ts";
import { withShortcut } from "../shell/with-shortcut.ts";
import { useNoteTitles } from "../vault/note-titles.ts";
import { asImageRead } from "../vault/image-source.ts";
import { useComingBack } from "../vault/coming-back.ts";
import { useSaving } from "../vault/saving-context.ts";
import { useCapabilities, useVault } from "../vault/vault-context.ts";
import { createLinkOpener } from "../vault/link-opener.ts";
import { useVaultListing } from "../vault/vault-listing.ts";
import { AddNote, CardPlace } from "./add-note.tsx";
import { CanvasToolbar } from "./canvas-actions.tsx";
import { useCanvasFocus } from "./canvas-focus.ts";
import { useCanvasMenu } from "./canvas-menu.tsx";
import { type OpensCard, useSelectionActions } from "./selection-actions.ts";
import { CardBlocks, CardView, CardWritingContext, GroupNames, GroupView } from "./canvas-card.tsx";
import { EdgesView } from "./canvas-edges.tsx";
import {
  cardOf,
  type ClientPoint,
  heldIn,
  isForNode,
  boxAt,
  isIn,
  isResizing,
  keyOf,
  type Modified,
  isInEditor,
  isInLabelBox,
  namedAt,
  onScrollbar,
  useEditingKeys,
  nodeOf,
  scrollableAt,
  useSafariPinch,
  useWheel,
} from "./canvas-input.ts";
import { isLetGo, isPressed, startsGesture } from "../shell/pointer-press.ts";
import { showPane } from "./canvas-on-screen.ts";
import { CanvasReadsContext, createCanvasReads } from "./canvas-reads.ts";
import type { CanvasSession } from "@kushi/core/workflows/canvas/canvas-session.ts";
import type { CardWriting } from "./card-writing.ts";
import { CarriedCard } from "./carried-card.tsx";
import { useDragIn } from "./drag-in.ts";
import { createDrawnPart, type DrawnPart } from "./drawn-part.ts";
import { EdgeHandles, EdgeOnItsWay, EdgeTarget } from "./edge-drawing.tsx";
import { askedOf, ExtendMenu } from "./extend-menu.tsx";
import { FindCard } from "./find-card.tsx";
import { LabelBox } from "./label-box.tsx";
import { newId } from "./new-id.ts";
import { usePasteImages } from "./paste-images.ts";
import { pixelsOf } from "./picture.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";
import { cardLabel, useCardTitle, useTitleOfFile } from "./card-label.ts";

/**
 * What is drawn of the canvas, where it lies on it. Moving and zooming only
 * moves the layer it is on, until something comes near or goes.
 */
const CanvasContents = memo(
  (props: {
    readonly canvas: Canvas;
    readonly part: DrawnPart;
    readonly selected: readonly string[];
    /** The cards and groups being dragged. */
    readonly dragged: readonly string[] | undefined;
    /** The card being written in. */
    readonly written: string | undefined;
    /** The edge whose text, or the group whose name, is being written. */
    readonly labelled: string | undefined;
    readonly detail: DetailLevel;
  }) => {
    const { canvas, part, detail, written, labelled } = props;
    const selected = useMemo(() => new Set(props.selected), [props.selected]);
    // One with the id of a card is not selected with it (`placedEdges`).
    const selectedEdges = useMemo(
      () => new Set(props.selected.filter((id) => nodeById(canvas, id) === undefined)),
      [canvas, props.selected],
    );
    const dragged = useMemo(() => new Set(props.dragged), [props.dragged]);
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
            selected={selected.has(node.id)}
            scrolls={selected.size === 1 && selected.has(node.id)}
            dragged={dragged.has(node.id)}
            written={node.id === written}
            detail={detail}
          />
        ) : (
          <GroupView
            key={node.id}
            group={node}
            selected={selected.has(node.id)}
            dragged={dragged.has(node.id)}
            label={detail !== "blocks"}
            written={node.id === labelled}
          />
        ),
      );
    return (
      <>
        {draw(part.nodes.filter((node) => under.has(node)))}
        <EdgesView
          edges={part.edges}
          labels={detail === "content"}
          selected={selectedEdges}
          dragged={dragged}
          labelled={labelled}
        />
        {detail === "blocks" && <CardBlocks canvas={canvas} />}
        {draw(part.nodes.filter((node) => !under.has(node)))}
        {detail === "blocks" && <GroupNames nodes={part.nodes} written={labelled} />}
      </>
    );
  },
);

/** The area being selected. */
const Marquee = ({ state: { preview, view } }: { readonly state: CanvasState }) => {
  if (preview?.area === undefined) return null;
  const { x, y, width, height } = rectToScreen(view, preview.area);
  return (
    <div className="canvas-marquee" style={{ left: x, top: y, width, height }} aria-hidden="true" />
  );
};

/** The border held, or one the mouse rests on that can be: the pointer says so. */
const gripShown = ({ gesture, grip }: CanvasState): Grip | undefined => {
  const drag = "press" in gesture ? gesture.press?.drag : undefined;
  return drag?.kind === "resizing" ? drag.grip : grip;
};

/** The most a name takes across, as the styles have it, to keep it in the pane. */
const TIP_WIDTH = 280;

const CardLabel = ({ card }: { readonly card: Card }) => cardLabel(card, useCardTitle(card));

/**
 * The name of a card that is a block of colour: the one the mouse rests on,
 * beside the pointer, or else the one with the focus, under it.
 */
const NameTip = ({ state, focused }: { state: CanvasState; focused: string | undefined }) => {
  const { canvas, hovered, detail, view, size, flight, gesture } = state;
  if (detail !== "blocks" || flight !== undefined || gesture.kind !== "idle") return null;
  // What a press there takes is the group, not the card under its name.
  if (state.pointed?.on !== undefined && state.pointed.on !== "inside") return null;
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
      <CardLabel card={card} />
    </p>
  );
};

/** Whether `target` is in the card written in, `written`, or in the box a label is: what is done there is the editor's. */
const isWritten = (target: EventTarget | null, written: string | undefined): boolean =>
  isIn(target, written) || isInLabelBox(target);

/** How much of a card stays in sight when its content goes on by a page. */
const PAGE = 0.9;

export const CanvasPane = (props: {
  /** What a screen reader calls it. */
  readonly name: string;
  readonly session: CanvasSession<CardWriting>;
  /** The view changed. */
  readonly onView: (view: View) => void;
  readonly opens: OpensCard;
  /** Opens the note, or the canvas, at `path`. */
  readonly openFile: (path: NotePath, beside?: boolean) => void;
}) => {
  const { session, onView } = props;
  const { store, writing } = session;
  const notices = useNotices();
  const vault = useVault();
  const capabilities = useCapabilities();
  const listing = useVaultListing();
  const noteTitles = useNoteTitles();
  const titleOf = useTitleOfFile();
  const titleOfFile = useRef(titleOf);
  useEffect(() => {
    titleOfFile.current = titleOf;
  }, [titleOf]);
  const comingBack = useComingBack();
  const { clock, openNotes } = useSaving();
  const [{ reads, partOf }] = useState(() => ({
    reads: createCanvasReads({
      vault,
      capabilities,
      listing,
      openNotes,
      comingBack,
      clock,
      store,
      noteRead: noteTitles.noteRead,
    }),
    partOf: createDrawnPart(),
  }));
  const state = useSyncExternalStore(store.subscribe, store.state);
  const written = state.writing?.card.id;
  const { openFile } = props;
  const links = useMemo(
    () =>
      createLinkOpener({
        files: reads.files,
        provisional: listing.provisional,
        writer: session.path,
        open: openFile,
        notices,
      }),
    [reads, listing, session, openFile, notices],
  );
  useEffect(() => links.close, [links]);
  const cardWriting = useMemo(
    () => ({
      writing,
      services: {
        linkFiles: {
          current: noteTitles.files,
          written: listing.writtenSince,
          onChange: noteTitles.subscribeFiles,
        },
        images: {
          read: (image: NotePath) =>
            asImageRead(
              vault,
              reads.images.read(image, reads.versionOf(image), () => true),
            ),
          onRetry: reads.onRetry,
        },
        path: session.path,
        openLink: links.open,
      },
    }),
    [vault, writing, reads, listing, noteTitles, session, links],
  );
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
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = shown;
      // In a pane there is no room for now, it is as it was: the view stays for when that is back.
      if (width > 0) store.measured({ width, height });
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(shown);
    const stopReading = reads.start();
    const forget = showPane({
      element: shown,
      store,
      drawing: reads.drawing,
      titleOf: (file) => titleOfFile.current(file),
      unsaved: session.unsaved,
      editor: writing.editor,
      composing: writing.composing,
    });
    return () => {
      stopReading();
      resized.disconnect();
      forget();
      store.stop();
    };
  }, [store, reads, session, writing]);

  // On its way the view is nowhere the person stopped.
  const { flight, size } = state;
  const hasNodes = state.canvas.nodes.length > 0;
  useEffect(() => {
    // Nor is there a place on an empty one: what comes later may lie anywhere.
    if (flight === undefined && size.width > 0 && hasNodes) onView(view);
  }, [flight, size.width, hasNodes, view, onView]);

  useEffect(() => {
    const cancel = () => void store.send({ type: "cancel" });
    window.addEventListener("blur", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      // The canvas is left.
      cancel();
      store.send({ type: "extendNot" });
    };
  }, [store]);

  useWheel(element, store, pointAt);
  useSafariPinch(element, store, pointAt);

  const act = (key: CanvasKey, card: string | undefined, event: Modified) =>
    doAsked(
      store.send({ type: "key", key, card, time: performance.now(), held: heldIn(event) }).asks,
    );

  /** What scrolls in the card `card` here: another pane may have the same one. */
  const bodyOf = useCallback(
    (card: string): HTMLElement | null | undefined =>
      pane.current?.querySelector(`[data-card="${CSS.escape(card)}"] > .canvas-card-body`),
    [],
  );
  /** Has a text card written in, with its editor there and the focus in it within the press that asks for it. */
  const write = useCallback(
    (event: Parameters<typeof writing.start>[0], at?: ClientPoint) => {
      const { flight: onWay, detail } = store.state();
      const there = at !== undefined && onWay === undefined && detail === "content";
      const caret = there ? { x: at.clientX, y: at.clientY } : undefined;
      const body = event.type === "write" ? bodyOf(event.card) : undefined;
      flushSync(() => writing.start(event, caret, body ?? undefined));
    },
    [store, writing, bodyOf],
  );
  /** Adds a text card with its middle at the canvas point `at`, and has it written in. */
  const addText = useCallback(
    (at: Point) =>
      write({
        type: "addText",
        card: newTextCard(newId(), at, store.state().canvas),
        time: performance.now(),
      }),
    [store, write],
  );

  // What floats beside its text goes with it.
  useLayoutEffect(() => writing.moved());

  const labelled = state.labelling?.id;
  const writtenIn = written ?? labelled;
  const focus = useCanvasFocus(store, pane, writtenIn);
  const { focused, focusOn, focusPane } = focus;
  /** A button outside the pane was pressed with a pointer: the keys are the canvas's again. */
  const takeKeys = () => {
    if (pane.current?.contains(document.activeElement) !== true) focusPane();
  };

  /** Has the text of an edge or the name of a group written, with its box there and the focus in it within the press that asks for it. */
  const writeLabel = useCallback((id: string) => flushSync(() => writing.label(id)), [writing]);
  /** Does what the card shows is for: writes in a text, `at` the point double-clicked, and opens anything else. */
  const openCard = (card: Card, at?: ClientPoint) => {
    if (card.kind !== "text") props.opens(card)?.();
    else if (canWrite(store.state())) {
      write({ type: "write", card: card.id, time: performance.now() }, at);
    }
  };

  /** `at`: where the press was that asked for it, if one did. */
  const doAsked = (asks: CanvasState["asks"], at?: ClientPoint) => {
    if (asks === undefined) return;
    if ("open" in asks) {
      const card = cardById(store.state().canvas, asks.open);
      if (card !== undefined) openCard(card, at);
    } else if ("label" in asks) {
      writeLabel(asks.label);
    } else if ("addText" in asks) {
      addText(asks.addText);
    } else if ("tick" in asks) {
      const { card: id, line } = asks.tick;
      const card = cardById(store.state().canvas, id);
      const text = card?.kind === "text" ? withTaskToggled(card.text, line) : undefined;
      if (text === undefined) return;
      store.send({ type: "edit", edits: [{ type: "changeNode", id, to: { text } }] });
    } else if ("scrollTo" in asks) {
      bodyOf(asks.scrollTo)?.scrollTo({ top: asks.top, behavior: "instant" });
    } else if ("scrollBy" in asks) {
      const body = bodyOf(asks.scrollBy);
      if (body === null || body === undefined) return;
      const top = body.scrollTop + asks.pages * PAGE * body.clientHeight;
      // Within what there is: no browser scrolls to infinity.
      const within = Math.max(0, Math.min(top, body.scrollHeight));
      body.scrollTo({ top: within, behavior: "instant" });
    }
  };

  const pointer = (event: PointerEvent) => ({
    pointer: event.pointerId,
    at: pointAt(event),
    time: event.timeStamp,
    held: heldIn(event),
  });

  /** The button of an image from the web pressed on a card: its click would not come to it, the pointer being taken here. */
  const loadPressed = useRef<HTMLElement>(undefined);
  const letGo = (event: PointerEvent) => {
    const load = loadPressed.current;
    loadPressed.current = undefined;
    // Moved on or pinched with, it was no click.
    if (load !== undefined && store.state().gesture.kind === "pressed") {
      store.send({ type: "cancel", pointer: event.pointerId });
      load.click();
      return;
    }
    doAsked(store.send({ type: "up", ...pointer(event) }).asks, event);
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
  /** Undoes, removes and so on, with the focus back on the canvas when what had it is gone; false where nothing is edited. */
  const edit = useCallback(
    (key: EditingKey): boolean => {
      if (store.state().allowed === "none") return false;
      writing.settle();
      const { asks } = store.send({
        type: "key",
        key,
        card: undefined,
        time: performance.now(),
        held: { command: false, shift: false, alt: false },
      });
      if (asks !== undefined && "say" in asks) {
        notices.show({
          key: "canvas-cannot-undo",
          tone: "info",
          text: t(canvasMessages.notUndone),
        });
      }
      if (document.activeElement === document.body || key === "remove") focusPane();
      return true;
    },
    [store, notices, focusPane, writing],
  );
  const page = element?.closest(".canvas-page") ?? null;
  useEditingKeys(page, edit);

  useDragIn({
    store,
    element,
    enabled: canAdd(state),
    pointAt,
    cardFor: (path) => {
      const file = listing.files()?.targets.find((each) => each.path === path)?.path;
      // Not a folder, nor the canvas on itself.
      return file === undefined || file === session.path()
        ? undefined
        : newFileCard(newId(), file, { x: 0, y: 0 });
    },
    onPress: () => writing.settle(),
    onDrag: (card) => void sizeOf(card),
    onAdded: focusOn,
  });
  /** Has the card of an image be as large as it asks for, once that is read. */
  const sizeOf = async ({ id, file }: FileCard) => {
    const path = parseNotePath(file);
    const type = imageMimeTypeOf(file);
    if (path._tag === "Err" || type === undefined) return;
    const bytes = await reads.images.read(path.value, reads.versionOf(path.value), () => true);
    const pixels = bytes._tag === "Ok" ? await pixelsOf(bytes.value, type) : undefined;
    if (pixels !== undefined) store.send({ type: "sized", card: id, size: imageCardSize(pixels) });
  };

  /** Where the mouse is over the canvas; undefined while it is not. */
  const mouseAt = useRef<ClientPoint>(undefined);
  /** The canvas point in the middle of what is in sight. */
  const middle = useCallback((): Point => {
    const { view: from, size: room } = store.state();
    return toCanvas(from, { x: room.width / 2, y: room.height / 2 });
  }, [store]);
  usePasteImages({
    session,
    page,
    placeAt: () =>
      mouseAt.current === undefined
        ? middle()
        : toCanvas(store.state().view, pointAt(mouseAt.current)),
    onAdded: focus.focusAdded,
  });

  const mayAdd = canAdd(state);
  /** Where a note is to be put, while one is being chosen (加入筆記…). */
  const [noteAt, setNoteAt] = useState<Rect>();
  const noteBox = useRef<HTMLInputElement>(null);
  const chooseNote = useCallback(
    (at: Point) => {
      writing.finish();
      const { nodes } = store.state().canvas;
      // The focus goes there within the press, as with 找卡片.
      flushSync(() => setNoteAt(placedAside(rectAround(at, FILE_CARD), nodes)));
      noteBox.current?.focus();
    },
    [store, writing],
  );
  const callOff = useCallback(() => void store.send({ type: "extendNot" }), [store]);
  const closeNote = useCallback(() => {
    setNoteAt(undefined);
    callOff();
  }, [callOff]);
  if (noteAt !== undefined && !mayAdd) setNoteAt(undefined);
  const { extending } = state;
  const asked = askedOf(state);
  /** Where the panel to choose it is open for: at the end of an edge let go, or where a note was asked for. */
  const notePlace = extending?.settled === true ? placeOf(extending) : noteAt;
  /** What the edge let go on empty canvas goes to was chosen. */
  const extendTo = {
    text: () => {
      if (asked === undefined) return;
      const card = { ...newTextCard(newId(), asked.to, state.canvas), rect: placeOf(asked) };
      write({ type: "addText", card, edge: edgeTo(asked, card.id), time: performance.now() });
    },
    file: () => {
      // The focus goes there within the press, as with 找卡片.
      flushSync(() => store.send({ type: "extend", adds: "file", settled: true }));
      noteBox.current?.focus();
    },
  };
  /** Puts the note, or another file, at `path` where it was to be, selected and with the focus on it. */
  const addNote = (path: NotePath) => {
    if (notePlace === undefined) return;
    const node: FileCard = { ...newFileCard(newId(), path, { x: 0, y: 0 }), rect: notePlace };
    store.send({
      type: "edit",
      edits: [
        { type: "addNode", node },
        ...(extending === undefined
          ? []
          : [{ type: "addEdge", edge: edgeTo(extending, node.id) } as const]),
      ],
      select: [node.id],
      repeated: { of: addingStep(node.id), time: 0 },
    });
    void sizeOf(node);
    // A block of colour says nothing of what was added: it is gone to, as a new text card is.
    if (store.state().detail === "blocks") {
      store.send({ type: "goTo", node: node.id, time: performance.now() });
    }
    focusOn(node.id);
    setNoteAt(undefined);
  };

  const selection = useSelectionActions({
    state,
    store,
    writing,
    focus,
    opens: props.opens,
    openCard,
    writeLabel,
    remove: () => void edit("remove"),
  });
  const { connectSelected, groupSelected, addGroupNamed } = selection;
  const addGroupAt = useCallback(
    (at: Point) => {
      writing.finish();
      addGroupNamed(newGroup(newId(), at, store.state().canvas));
    },
    [store, writing, addGroupNamed],
  );

  const canUndo = state.allowed !== "none" && (state.editing?.undos.length ?? 0) > 0;
  const canRedo = state.allowed !== "none" && (state.editing?.redos.length ?? 0) > 0;
  const canSelect = state.allowed !== "none" && hasNodes;
  const canRemove = state.allowed !== "none" && state.selected.length > 0;
  /** Adds a text card in the middle of what is in sight. */
  const addTextHere = useCallback(
    () =>
      leavePage(() => {
        writing.finish();
        addText(middle());
      }),
    [writing, addText, middle],
  );
  const addNoteHere = useCallback(
    () => leavePage(() => chooseNote(middle())),
    [chooseNote, middle],
  );
  const addGroupHere = useCallback(
    () => leavePage(() => addGroupAt(middle())),
    [addGroupAt, middle],
  );
  const { openForSelection, ...menu } = useCanvasMenu({
    state,
    store,
    writing,
    pane,
    pointAt,
    selection,
    isWritten: (target) => isWritten(target, written),
    putAt: { addNote: chooseNote, addTextCard: addText, addGroup: addGroupAt },
    onClose: focusPane,
  });
  useOfferCommands(
    useMemo(() => {
      const does = (key: EditingKey) => () => void edit(key);
      return {
        ...(hasNodes ? { findCard: openFind } : {}),
        ...(mayAdd
          ? { addNote: addNoteHere, addTextCard: addTextHere, addGroup: addGroupHere }
          : {}),
        ...(connectSelected === undefined
          ? {}
          : { connectSelected: () => leavePage(connectSelected) }),
        ...(groupSelected === undefined ? {} : { groupSelected: () => leavePage(groupSelected) }),
        ...(canUndo ? { undo: does("undo") } : {}),
        ...(canRedo ? { redo: does("redo") } : {}),
        ...(canSelect ? { selectAll: does("selectAll") } : {}),
        ...(canRemove ? { removeFromCanvas: does("remove"), selectionMenu: openForSelection } : {}),
      };
    }, [
      hasNodes,
      openFind,
      mayAdd,
      addNoteHere,
      addTextHere,
      addGroupHere,
      connectSelected,
      groupSelected,
      openForSelection,
      edit,
      canUndo,
      canRedo,
      canSelect,
      canRemove,
    ]),
  );
  /** The zoom bar does not take the focus from what is being written. */
  const keepFocus = (event: MouseEvent) => {
    if (writtenIn !== undefined) event.preventDefault();
  };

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
        aria-label={t(canvasMessages.label, { name: props.name })}
        tabIndex={0}
        data-gesture={gesture.kind}
        data-detail={state.detail}
        data-allowed={state.allowed}
        data-grip={gripShown(state)}
        data-pointed={state.pointed?.on}
        data-accepted={state.preview?.accepted}
        onPointerDown={(event) => {
          menu.pressed("pointer");
          // In what is being written it is the editor's.
          if (isWritten(event.target, written)) return;
          writing.settle();
          if (!startsGesture(event) || onScrollbar(event)) return;
          loadPressed.current = imageLoadButtonAt(event.target);
          // From here on its events come here, wherever it goes, until it is let go or taken away.
          event.currentTarget.setPointerCapture(event.pointerId);
          store.send({
            type: "down",
            touch: event.pointerType === "touch",
            scrollable: scrollableAt(event.target),
            box: boxAt(event.target),
            named: namedAt(event.target),
            newEdge: newId(),
            ...pointer(event),
          });
        }}
        onPointerMove={(event) => {
          if (isLetGo(event)) {
            letGo(event);
            return;
          }
          doAsked(store.send({ type: "move", pressed: isPressed(event), ...pointer(event) }).asks);
          if (event.pointerType === "touch") return;
          mouseAt.current = { clientX: event.clientX, clientY: event.clientY };
          const at = isWritten(event.target, written) ? undefined : pointAt(event);
          store.send({ type: "hover", at, named: namedAt(event.target) });
        }}
        onPointerLeave={() => {
          mouseAt.current = undefined;
          store.send({ type: "hover", at: undefined });
        }}
        onPointerUp={(event) => {
          if (event.button === 0) letGo(event);
        }}
        onPointerCancel={(event) => void store.send({ type: "cancel", pointer: event.pointerId })}
        onLostPointerCapture={(event) =>
          void store.send({ type: "cancel", pointer: event.pointerId })
        }
        onContextMenu={menu.onContextMenu}
        // The browser's own drag would take the pointer away.
        onDragStart={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          menu.pressed("key");
          const inEditor = isInEditor(event.target);
          if (inEditor) {
            // All are the editor's, and the input method's; what they leave of Escape, however it is pressed, ends it, and Tab goes on from the card.
            if (event.defaultPrevented || isCompositionEvent(event.nativeEvent)) return;
            if (event.key === "Escape") {
              event.preventDefault();
              writing.finish();
              return;
            }
            if (isInLabelBox(event.target) && event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              writing.finish();
              return;
            }
            if (event.key !== "Tab") return;
          }
          if (event.key === "Tab" && !event.metaKey && !event.ctrlKey && !event.altKey) {
            const step = event.shiftKey ? -1 : 1;
            if (focus.focusNext(nodeOf(event.target), step)) event.preventDefault();
            return;
          }
          const isIdle = store.state().gesture.kind === "idle";
          const key = keyOf(event, !isIdle);
          if (key === undefined) return;
          // With nothing to resize, it is the browser's.
          if (isResizing(key) && resizedByKeys(store.state()) === undefined) return;
          event.preventDefault();
          // In the middle of a gesture it only ends that.
          if (key === "escape" && isIdle) focus.leave();
          act(key, (isForNode(key) ? nodeOf : cardOf)(event.target), event);
        }}
        // Where the canvas is does not change: only `focusNext` brings what it goes to into sight,
        // not the window or a dialog that gives the focus back, nor a press.
        onFocus={focus.onFocus}
        onBlur={focus.onBlur}
      >
        <div
          className="canvas-layer"
          style={{
            "--zoom": view.zoom,
            "--name-size": nameSize(view.zoom),
            transform: `scale(${view.zoom}) translate(${-view.x}px, ${-view.y}px)`,
          }}
        >
          <CanvasReadsContext value={reads}>
            <CardWritingContext value={cardWriting}>
              <CanvasContents
                canvas={state.shown}
                part={partOf(state, focused)}
                selected={state.selected}
                dragged={state.preview?.ids}
                written={written}
                labelled={labelled}
                detail={state.detail}
              />
            </CardWritingContext>
          </CanvasReadsContext>
          <LabelBox state={state} writing={writing} />
          <EdgeOnItsWay state={state} />
          {asked !== undefined && <CardPlace rect={placeOf(asked)} />}
          {notePlace !== undefined && <CardPlace rect={notePlace} />}
        </div>
      </div>
      <CarriedCard state={state} pane={element} />
      <EdgeTarget state={state} />
      <EdgeHandles state={state} />
      <Marquee state={state} />
      <NameTip state={state} focused={focused} />
      <CanvasToolbar
        state={state}
        actions={selection.actions.flat()}
        choices={selection.choices}
        onChoose={selection.choose}
        onColor={selection.color}
        onArrows={selection.arrows}
        onPressed={takeKeys}
      />
      {menu.menu}
      {asked !== undefined && (
        <ExtendMenu
          key={asked.edge}
          asked={asked}
          view={view}
          pane={pane}
          onPoint={(adds) => void store.send({ type: "extend", adds, settled: false })}
          choose={extendTo}
          onClose={callOff}
          giveFocusBack={focusPane}
        />
      )}
      {state.shown.nodes.length === 0 && <p className="canvas-empty">{t(canvasMessages.empty)}</p>}
      {finding && (
        <FindCard
          canvas={state.canvas}
          box={findBox}
          onChoose={goTo}
          onClose={closeFind}
          giveFocusBack={focusPane}
        />
      )}
      {notePlace !== undefined && (
        <AddNote
          // Asked for again elsewhere, it opens there.
          key={`${notePlace.x} ${notePlace.y}`}
          canvas={state.canvas}
          self={session.path()}
          place={notePlace}
          view={view}
          size={size}
          box={noteBox}
          onChoose={addNote}
          onClose={closeNote}
          giveFocusBack={focusPane}
        />
      )}
      <div
        className="canvas-zoom"
        role="toolbar"
        aria-label={t(canvasMessages.zoomBar)}
        onMouseDown={keepFocus}
        // With the keys the focus stays on the button; `detail` counts the clicks of a pointer.
        onClick={({ detail }) => {
          if (detail > 0) takeKeys();
        }}
      >
        <ZoomButton command="zoomOut" onPress={(event) => act("zoomOut", undefined, event)}>
          <MinusIcon />
        </ZoomButton>
        <ZoomLevel zoom={view.zoom} />
        <ZoomButton command="zoomIn" onPress={(event) => act("zoomIn", undefined, event)}>
          <PlusIcon />
        </ZoomButton>
        <ZoomButton command="zoomToFit" onPress={(event) => act("fit", undefined, event)}>
          {t(canvasMessages.zoomToFit)}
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

/** How long the zoom stays the same, in milliseconds, before a screen reader is told of it. */
const REST_MS = 400;

/** The zoom, and out loud only where it comes to rest: every step of the way would be read out. */
const ZoomLevel = ({ zoom }: { readonly zoom: number }) => {
  const { clock } = useSaving();
  const level = `${percent(zoom)}%`;
  const [said, setSaid] = useState(level);
  useEffect(() => clock.after(REST_MS, () => setSaid(level)), [clock, level]);
  return (
    <>
      <span className="canvas-zoom-level" aria-hidden="true">
        {level}
      </span>
      <output className="visually-hidden" aria-label={t(canvasMessages.zoomLevel)}>
        {said}
      </output>
    </>
  );
};

/** A button of the zoom bar. */
const ZoomButton = (props: {
  readonly command: "zoomIn" | "zoomOut" | "zoomToFit";
  readonly onPress: (event: Modified) => void;
  readonly children: ReactNode;
}) => {
  const name = t(canvasMessages[props.command]);
  return (
    <button
      type="button"
      className="canvas-zoom-button"
      aria-label={name}
      title={withShortcut(name, props.command)}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  );
};
