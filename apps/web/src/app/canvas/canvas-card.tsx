/** What lies on a canvas (白板): the cards (卡片), and the groups (群組) under them. */
import { type CSSProperties, memo, type ReactNode, useLayoutEffect, useRef } from "react";
import {
  type BackgroundStyle,
  type CanvasColor,
  type Card,
  cardName,
  type FileCard,
  type Group,
  type LinkCard,
  type Rect,
  type TextCard,
} from "@kushi/core/core/canvas/index.ts";
import { isImagePath, isNote, nameOf } from "@kushi/core/core/vault/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { showNote } from "../../editor/view/index.ts";
import { FileName } from "../vault/file-name.tsx";
import { type CardContent, useFindFile, usePicture } from "./canvas-files.ts";

/** What has no colour of its own takes the one the styles give it. */
export const colorStyle = (color: CanvasColor | undefined): CSSProperties =>
  color === undefined
    ? {}
    : { "--canvas-color": color.startsWith("#") ? color : `var(--canvas-${color})` };

declare module "react" {
  interface CSSProperties {
    readonly "--canvas-color"?: string;
    readonly "--zoom"?: number;
  }
}

/** Where something is on the canvas, before the view moves and scales it all. */
const placeStyle = ({ x, y, width, height }: Rect): CSSProperties => ({
  left: x,
  top: y,
  width,
  height,
});

/** A card's frame: what it is and is called, for a screen reader, the snapshot and the keys. */
const Frame = (props: {
  readonly card: Card;
  readonly selected: boolean;
  readonly content: CardContent;
  readonly className?: string;
  readonly children: ReactNode;
}) => {
  const { card, content } = props;
  return (
    <article
      className={["canvas-card", props.className].filter(Boolean).join(" ")}
      style={{ ...placeStyle(card.rect), ...colorStyle(card.color) }}
      tabIndex={0}
      aria-label={cardName(card)}
      aria-description={props.selected ? "已選取" : undefined}
      data-card={card.id}
      data-kind={card.kind}
      data-selected={props.selected}
      data-content={content}
      data-colored={card.color !== undefined}
    >
      <div className="canvas-card-body">{props.children}</div>
    </article>
  );
};

type CardProps<Shown extends Card> = { readonly card: Shown; readonly selected: boolean };

/** A text as a note shows it, not to be edited. */
const TextCardView = ({ card, selected }: CardProps<TextCard>) => {
  const text = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (text.current !== null) showNote(text.current, card.text);
  }, [card.text]);
  return (
    <Frame card={card} selected={selected} content="shown">
      <div ref={text} />
    </Frame>
  );
};

/** An address, only written: nothing is asked of the site it names. */
const LinkCardView = ({ card, selected }: CardProps<LinkCard>) => (
  <Frame card={card} selected={selected} content="shown">
    <p className="canvas-card-url">{card.url}</p>
  </Frame>
);

const Missing = () => <p className="canvas-card-hint">找不到這個檔案</p>;

/** A file's name, a note's with its section: until a note's text shows, all there is of it. */
const Title = ({ card }: { readonly card: FileCard }) => (
  <p className="canvas-card-title">
    {card.subpath === undefined ? <FileName name={nameOf(card.file)} /> : cardName(card)}
  </p>
);

const FAILED: Readonly<Partial<Record<CardContent, string>>> = {
  offline: "離線時無法顯示這張圖片。",
  failed: "無法顯示這張圖片。",
};

const ImageCardView = ({ card, selected }: CardProps<FileCard>) => {
  const { url, content } = usePicture(useFindFile()(card.file));
  return (
    <Frame
      card={card}
      selected={selected}
      content={content}
      {...(url === undefined ? {} : { className: "canvas-card-image" })}
    >
      {url === undefined ? (
        <>
          <Title card={card} />
          {content === "missing" ? (
            <Missing />
          ) : (
            FAILED[content] !== undefined && <p className="canvas-card-hint">{FAILED[content]}</p>
          )}
        </>
      ) : (
        <img src={url} alt="" draggable={false} />
      )}
    </Frame>
  );
};

/** A note or another file: its name. */
const FileCardView = ({ card, selected }: CardProps<FileCard>) => {
  const missing = useFindFile()(card.file) === "missing";
  return (
    <Frame
      card={card}
      selected={selected}
      content={missing ? "missing" : isNote(card.file) ? "unread" : "shown"}
    >
      <Title card={card} />
      {missing && <Missing />}
    </Frame>
  );
};

export const CardView = memo(({ card, selected }: CardProps<Card>): ReactNode => {
  switch (card.kind) {
    case "text":
      return <TextCardView card={card} selected={selected} />;
    case "link":
      return <LinkCardView card={card} selected={selected} />;
    case "file":
      return isImagePath(card.file) ? (
        <ImageCardView card={card} selected={selected} />
      ) : (
        <FileCardView card={card} selected={selected} />
      );
    default:
      return unreachable(card);
  }
});

const Background = (props: { readonly file: string; readonly style: BackgroundStyle }) => {
  const { url } = usePicture(useFindFile()(props.file));
  return (
    <div
      className="canvas-group-background"
      data-background={props.style}
      data-shown={url !== undefined}
      style={url === undefined ? {} : { backgroundImage: `url("${url}")` }}
    />
  );
};

export const GroupView = memo(({ group }: { readonly group: Group }) => (
  <section
    className="canvas-group"
    style={{ ...placeStyle(group.rect), ...colorStyle(group.color) }}
    role="group"
    tabIndex={0}
    aria-label={group.label === "" ? "沒有名稱的群組" : group.label}
    data-group={group.id}
  >
    {group.background !== undefined && (
      <Background file={group.background.file} style={group.background.style} />
    )}
    {group.label !== "" && <p className="canvas-group-label">{group.label}</p>}
  </section>
));
