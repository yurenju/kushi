/** What lies on a canvas (白板): the cards (卡片), and the groups (群組) under them. */
import {
  type CSSProperties,
  createContext,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type BackgroundStyle,
  blocksOf,
  type Canvas,
  type CanvasColor,
  type CanvasNode,
  type Card,
  type DetailLevel,
  type FileCard,
  type Group,
  type LinkCard,
  type Rect,
  type TextCard,
} from "@kushi/core/core/canvas/index.ts";
import { isImagePath, isNote, nameOf, type NotePath } from "@kushi/core/core/vault/index.ts";
import { panic, unreachable } from "@kushi/core/lib/result/index.ts";
import { FileName } from "../vault/file-name.tsx";
import type { NoteOutcome } from "../vault/note-reads.ts";
import { type CardContent, type FoundFile, useFindFile } from "./canvas-files.ts";
import { useNoteOutcome, useRestedOn, useRestsOn } from "./canvas-reads.ts";
import { CardText } from "./card-text.tsx";
import type { CardEditorServices, CardWriting } from "./card-writing.ts";
import { usePicture } from "./picture.ts";
import type { Message } from "@kushi/core/lib/i18n/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";
import { cardLabel, useCardTitle } from "./card-label.ts";

/** The path of the canvas on screen. */
export const CanvasPathContext = createContext<NotePath | undefined>(undefined);

/** Writing in the text cards of the canvas on screen, and what their editor uses. */
export const CardWritingContext = createContext<
  { readonly writing: CardWriting; readonly services: CardEditorServices } | undefined
>(undefined);

const useCardWriting = () =>
  useContext(CardWritingContext) ?? panic("a text card outside a canvas pane");

/** What has no colour of its own takes the one the styles give it. */
export const colorStyle = (color: CanvasColor | undefined): CSSProperties =>
  color === undefined
    ? {}
    : { "--canvas-color": color.startsWith("#") ? color : `var(--canvas-${color})` };

declare module "react" {
  interface CSSProperties {
    readonly "--canvas-color"?: string;
    readonly "--zoom"?: number;
    readonly "--name-size"?: number;
    readonly "--card-height"?: number;
  }
}

/** Where something is on the canvas, before the view moves and scales it all. */
const placeStyle = ({ x, y, width, height }: Rect): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
});

/** Tells the card's frame how far its content has come. */
type OnContent = (content: CardContent) => void;

type ContentProps<Shown extends Card> = {
  readonly card: Shown;
  /** Whether all of it is to be drawn, for it to be scrolled. */
  readonly selected: boolean;
  readonly onContent: OnContent;
};

/** Tells `onContent` of `content` before it is painted. */
const useTold = (content: CardContent, onContent: OnContent) => {
  useLayoutEffect(() => onContent(content), [content, onContent]);
};

/** A text as a note shows it, not to be edited; what it embeds is found from the canvas. */
const TextContent = ({ card, selected, onContent }: ContentProps<TextCard>) => {
  const [drawn, setDrawn] = useState(false);
  const { writing } = useCardWriting();
  const { id } = card;
  const leftAt = useCallback(() => writing.leftAt(id), [writing, id]);
  useTold(drawn ? "shown" : "loading", onContent);
  return (
    <CardText
      leftAt={leftAt}
      text={card.text}
      path={useContext(CanvasPathContext) ?? panic("a card outside a canvas")}
      height={card.rect.height}
      all={selected}
      images={useRestedOn(card.id)}
      onDrawn={setDrawn}
    />
  );
};

/** Kushi's editor in the card `card`; what is typed goes to the state machine, not through here. */
const CardEditor = memo(
  ({ card, onContent }: { readonly card: string; readonly onContent: OnContent }) => {
    const { writing, services } = useCardWriting();
    const host = useRef<HTMLDivElement>(null);
    useTold("shown", onContent);
    useLayoutEffect(
      () => (host.current === null ? undefined : writing.mount(host.current, card, services)),
      [writing, services, card],
    );
    return <div ref={host} className="canvas-card-editor" />;
  },
);

/** An address, only written: nothing is asked of the site it names. */
const LinkContent = ({ card, onContent }: ContentProps<LinkCard>) => {
  useTold("shown", onContent);
  return <p className="canvas-card-url">{card.url}</p>;
};

/** What a card is called, a file's extension faint. */
const Name = ({ card }: { readonly card: Card }) => {
  const title = useCardTitle(card);
  return title === undefined && card.kind === "file" && card.subpath === undefined ? (
    <FileName name={nameOf(card.file)} />
  ) : (
    cardLabel(card, title)
  );
};

const Title = ({ card }: { readonly card: FileCard }) => (
  <p className="canvas-card-title">
    <Name card={card} />
  </p>
);

const Hint = ({ children }: { readonly children: string }) => (
  <p className="canvas-card-hint">{children}</p>
);

const IMAGE_HINTS: Readonly<Partial<Record<CardContent, Message>>> = {
  offline: canvasMessages.imageOffline,
  missing: canvasMessages.fileMissing,
  failed: canvasMessages.imageFailed,
};

const ImageContent = ({ card, onContent }: ContentProps<FileCard>) => {
  const { url, content } = usePicture(useFindFile()(card.file), useRestedOn(card.id));
  useTold(content, onContent);
  if (url !== undefined) return <img className="canvas-card-picture" src={url} alt="" />;
  const hint = IMAGE_HINTS[content];
  return (
    <>
      <Title card={card} />
      {hint !== undefined && <Hint>{t(hint)}</Hint>}
    </>
  );
};

/** How far a note has come whose text is not drawn, `asked` for or not. */
const contentOf = (outcome: NoteOutcome | undefined, asked: boolean): CardContent => {
  if (outcome === undefined) return asked ? "loading" : "unread";
  switch (outcome._tag) {
    case "Read":
      return "loading";
    case "NotDownloaded":
      return "offline";
    case "NotText":
    case "Failed":
      return "failed";
    default:
      return unreachable(outcome);
  }
};

/** A note: its name, and its text once that was read. */
const NoteContent = (props: ContentProps<FileCard> & { readonly path: NotePath }) => {
  const { card, path } = props;
  const outcome = useNoteOutcome(path);
  const rested = useRestedOn(card.id);
  const [drawn, setDrawn] = useState(false);
  const content = contentOf(outcome, useRestsOn(card.id));
  useTold(drawn ? "shown" : content, props.onContent);
  return (
    <>
      <Title card={card} />
      {outcome?._tag === "Read" && (
        <CardText
          text={outcome.text}
          path={path}
          section={card.subpath}
          bodyOnly
          height={card.rect.height}
          all={props.selected}
          images={rested}
          onDrawn={setDrawn}
        />
      )}
      {content === "failed" && <Hint>{t(canvasMessages.noteFailed)}</Hint>}
    </>
  );
};

/** A file Kushi shows nothing of but its name, or one that is not there. */
const NamedFileContent = (props: ContentProps<FileCard> & { readonly path: FoundFile }) => {
  const { card, path } = props;
  const missing = path === "missing";
  useTold(missing ? "missing" : isNote(card.file) ? "unread" : "shown", props.onContent);
  return (
    <>
      <Title card={card} />
      {missing && <Hint>{t(canvasMessages.fileMissing)}</Hint>}
    </>
  );
};

const FileContent = (props: ContentProps<FileCard>) => {
  const path = useFindFile()(props.card.file);
  return path !== "missing" && path !== "unknown" && isNote(path) ? (
    // Another note in its place starts over.
    <NoteContent key={path} {...props} path={path} />
  ) : (
    <NamedFileContent {...props} path={path} />
  );
};

/** Whether two cards show the same in the same height, wherever they lie: what is moved is not drawn anew. */
const showSame = (a: Card, b: Card): boolean => {
  if (a === b) return true;
  if (a.id !== b.id || a.rect.height !== b.rect.height) return false;
  switch (a.kind) {
    case "text":
      return b.kind === "text" && a.text === b.text;
    case "link":
      return b.kind === "link" && a.url === b.url;
    case "file":
      return b.kind === "file" && a.file === b.file && a.subpath === b.subpath;
    default:
      return unreachable(a);
  }
};

const Content = memo(
  ({ card, ...more }: ContentProps<Card>): ReactNode => {
    switch (card.kind) {
      case "text":
        return <TextContent card={card} {...more} />;
      case "link":
        return <LinkContent card={card} {...more} />;
      case "file":
        return isImagePath(card.file) ? (
          <ImageContent card={card} {...more} />
        ) : (
          <FileContent card={card} {...more} />
        );
      default:
        return unreachable(card);
    }
  },
  (a, b) => a.selected === b.selected && a.onContent === b.onContent && showSame(a.card, b.card),
);

/**
 * A card: its frame, which says what it is and is called to a screen reader,
 * the snapshot and the keys, and stays the same element, with the focus,
 * at every level of detail; in it what the level shows. As a block of colour
 * (`CardBlocks`) only its frame is left, for a card chosen or with the focus.
 */
export const CardView = memo(
  (props: {
    readonly card: Card;
    readonly selected: boolean;
    /** Whether its content scrolls: it alone is selected. */
    readonly scrolls: boolean;
    readonly dragged: boolean;
    /** Whether it is being written in: then its content is an editor, at every level of detail. */
    readonly written: boolean;
    readonly detail: DetailLevel;
  }): ReactNode => {
    const { card, selected, scrolls, dragged, written } = props;
    const detail = written ? "content" : props.detail;
    const [content, setContent] = useState<CardContent>("unread");
    const title = useCardTitle(card);
    return (
      <article
        className="canvas-card"
        style={{
          ...placeStyle(card.rect),
          ...colorStyle(card.color),
          "--card-height": card.rect.height,
        }}
        // The canvas is one stop: its own keys go over what lies on it (canvas-pane.tsx).
        tabIndex={-1}
        aria-label={cardLabel(card, title)}
        aria-description={selected ? t(canvasMessages.selected) : undefined}
        data-card={card.id}
        data-kind={card.kind}
        data-selected={selected}
        data-scrolls={scrolls}
        data-dragged={dragged}
        data-written={written}
        data-content={detail === "content" ? content : "named"}
        data-colored={card.color !== undefined}
      >
        {detail === "content" && (
          <div className="canvas-card-body">
            {written ? (
              <CardEditor card={card.id} onContent={setContent} />
            ) : (
              <Content card={card} selected={scrolls} onContent={setContent} />
            )}
          </div>
        )}
        {detail === "names" && (
          <p className="canvas-card-name">
            <Name card={card} />
          </p>
        )}
      </article>
    );
  },
);

/** A card's corners as a block, in canvas pixels. */
const BLOCK_CORNER = 30;

/** A rounded rectangle, as `shapesIn` (snapshot.ts) reads it back. */
const blockShape = ({ x, y, width, height }: Rect): string => {
  const r = Math.min(BLOCK_CORNER, width / 2, height / 2);
  const corner = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`;
  return [
    `M${x + r} ${y}h${width - 2 * r}`,
    corner(r, r),
    `v${height - 2 * r}`,
    corner(-r, r),
    `h${2 * r - width}`,
    corner(-r, -r),
    `v${2 * r - height}`,
    corner(r, -r),
    "z",
  ].join("");
};

/**
 * The cards as blocks of colour: one shape for all those of a colour. Moving
 * and zooming a thousand of them so takes less than an element for each
 * does, and much less than drawing them anew on a `<canvas>` in each frame.
 */
export const CardBlocks = memo(({ canvas }: { readonly canvas: Canvas }) => {
  const byColor = Map.groupBy(blocksOf(canvas), ({ color }) => color);
  return (
    <svg className="canvas-blocks" width="1" height="1" aria-hidden="true">
      {[...byColor].map(([color, blocks]) => (
        <path
          key={color ?? ""}
          style={colorStyle(color)}
          data-color={color ?? ""}
          d={blocks.map(({ rect }) => blockShape(rect)).join("")}
        />
      ))}
    </svg>
  );
});

const Background = (props: {
  readonly group: string;
  readonly file: string;
  readonly style: BackgroundStyle;
}) => {
  const { url } = usePicture(useFindFile()(props.file), useRestedOn(props.group));
  return (
    <div
      className="canvas-group-background"
      data-background={props.style}
      data-shown={url !== undefined}
      style={url === undefined ? {} : { backgroundImage: `url("${url}")` }}
    />
  );
};

/** `label`: whether it says its name itself, rather than `GroupNames` over the blocks. */
export const GroupView = memo(
  ({
    group,
    selected,
    dragged,
    label,
    written,
  }: {
    readonly group: Group;
    readonly selected: boolean;
    readonly dragged: boolean;
    readonly label: boolean;
    /** Whether its name is being written. */
    readonly written: boolean;
  }) => (
    <section
      className="canvas-group"
      style={{ ...placeStyle(group.rect), ...colorStyle(group.color) }}
      role="group"
      tabIndex={-1}
      aria-label={group.label === "" ? t(canvasMessages.unnamedGroup) : group.label}
      aria-description={selected ? t(canvasMessages.selected) : undefined}
      data-group={group.id}
      data-colored={group.color !== undefined}
      data-selected={selected}
      data-dragged={dragged}
    >
      {group.background !== undefined && (
        <Background group={group.id} file={group.background.file} style={group.background.style} />
      )}
      {label && group.label !== "" && (
        <p className="canvas-group-label" data-name-of={group.id} data-covered={written}>
          {group.label}
        </p>
      )}
    </section>
  ),
);

/** The names of the groups among `nodes` over the blocks of their cards, in the middle of each; the groups themselves say them. */
export const GroupNames = memo(
  ({
    nodes,
    written,
  }: {
    readonly nodes: readonly CanvasNode[];
    /** The group whose name is being written. */
    readonly written: string | undefined;
  }) =>
    nodes.map(
      (node) =>
        node.kind === "group" &&
        node.label !== "" && (
          <p
            key={node.id}
            className="canvas-group-name"
            style={{
              left: node.rect.x + node.rect.width / 2,
              top: node.rect.y + node.rect.height / 2,
              ...colorStyle(node.color),
            }}
            aria-hidden="true"
            data-name-of={node.id}
            data-covered={node.id === written}
          >
            {node.label}
          </p>
        ),
    ),
);
