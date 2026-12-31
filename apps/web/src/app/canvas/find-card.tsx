/** 找卡片 (Canvas in docs/design-system.md): a box over a canvas (白板) to find a card or a group in by name. */
import { type RefObject, useMemo, useState } from "react";
import { type Canvas, createCanvasSearch, type Findable } from "@kushi/core/core/canvas/index.ts";
import { SearchIcon } from "../icons.tsx";
import { Marked, MarkedFileName } from "../shell/marked.tsx";
import { withShortcut } from "../shell/with-shortcut.ts";
import { useTitleOfFile } from "./card-label.ts";
import { SearchPanel } from "./search-panel.tsx";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** The top bar's magnifier, there while the canvas open has something to find. */
export const FindCardButton = (props: { readonly onFind: () => void }) => (
  <button
    type="button"
    className="top-bar-button"
    aria-label={t(canvasMessages.find)}
    title={withShortcut(t(canvasMessages.find), "findCard")}
    onClick={props.onFind}
  >
    <SearchIcon />
  </button>
);

/** Where what was found is, to tell it from others of its name; "" when there is nothing to say. */
export const whereOf = ({ kind, fileName, folder, group, nth }: Findable): string =>
  [
    kind === "group" ? t(canvasMessages.group) : undefined,
    fileName,
    folder,
    group,
    nth && t(kind === "group" ? canvasMessages.nthGroup : canvasMessages.nthCard, { number: nth }),
  ]
    .filter((each) => each !== undefined)
    .join(" · ");

/** The open panel: the box, and under it what on `canvas` has the name typed, nothing until something is. */
export const FindCard = (props: {
  readonly canvas: Canvas;
  /** Where to put the focus when it is asked for again. */
  readonly box: RefObject<HTMLInputElement | null>;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  /** It is about to go with the focus in it: gives that back. */
  readonly giveFocusBack: () => void;
}) => {
  const { canvas } = props;
  const titleOf = useTitleOfFile();
  const search = useMemo(() => createCanvasSearch(canvas, titleOf), [canvas, titleOf]);
  const [query, setQuery] = useState("");
  const { found, total } = useMemo(() => search.search(query), [search, query]);
  const more = total - found.length;
  const says =
    query.trim() === ""
      ? ""
      : total === 0
        ? t(canvasMessages.noCardFound)
        : more > 0
          ? t(canvasMessages.moreFound, { count: more })
          : "";
  return (
    <SearchPanel
      kind="find"
      label={t(canvasMessages.find)}
      placeholder={t(canvasMessages.findHint)}
      listLabel={t(canvasMessages.findList)}
      box={props.box}
      options={found.map(({ item, matches, placeMatches }) => ({
        id: item.id,
        shows: (
          <>
            <Name item={item} matches={matches} />
            <Where item={item} matches={placeMatches} />
          </>
        ),
      }))}
      says={says}
      onQuery={setQuery}
      onChoose={props.onChoose}
      onClose={props.onClose}
      giveFocusBack={props.giveFocusBack}
    />
  );
};

/** `matches` are of the file name, which comes first. */
const Where = (props: {
  readonly item: Findable;
  readonly matches: Parameters<typeof Marked>[0]["ranges"];
}) => {
  const where = whereOf(props.item);
  return (
    where !== "" && (
      <span className="canvas-find-where">
        <Marked text={where} ranges={props.matches} />
      </span>
    )
  );
};

const Name = (props: {
  readonly item: Findable;
  readonly matches: Parameters<typeof Marked>[0]["ranges"];
}) => {
  const { item, matches } = props;
  return (
    <span className="canvas-find-name">
      {item.kind === "group" ? (
        <Marked text={item.name} ranges={matches} />
      ) : (
        <MarkedFileName name={item.name} isNote={item.kind === "note"} ranges={matches} />
      )}
      {item.section}
    </span>
  );
};
