/** 找卡片 (Canvas in docs/design-system.md): a box over a canvas (白板) to find a card or a group in by name. */
import { type RefObject, useMemo, useState } from "react";
import { type Canvas, createCanvasSearch, type Findable } from "@kushi/core/core/canvas/index.ts";
import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";
import { SearchIcon } from "../icons.tsx";
import { Marked, MarkedFileName } from "../shell/marked.tsx";
import { SearchPanel } from "./search-panel.tsx";

/** The top bar's magnifier, there while the canvas open has something to find. */
export const FindCardButton = (props: { readonly onFind: () => void }) => (
  <button
    type="button"
    className="top-bar-button"
    aria-label="找卡片"
    title={`找卡片（${shortcutLabel("findCard", platform())}）`}
    onClick={props.onFind}
  >
    <SearchIcon />
  </button>
);

const NOT_FOUND = "沒有相符的卡片。只比對筆記、檔案和群組的名稱，不搜尋內容。";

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
  const search = useMemo(() => createCanvasSearch(canvas), [canvas]);
  const [query, setQuery] = useState("");
  const { found, total } = useMemo(() => search.search(query), [search, query]);
  const more = total - found.length;
  const says =
    query.trim() === ""
      ? ""
      : total === 0
        ? NOT_FOUND
        : more > 0
          ? `還有 ${more} 個相符，多打幾個字縮小範圍。`
          : "";
  return (
    <SearchPanel
      kind="find"
      label="找卡片"
      placeholder="輸入筆記、檔案或群組的名稱"
      listLabel="找到的卡片和群組"
      box={props.box}
      options={found.map(({ item, matches }) => ({
        id: item.id,
        shows: (
          <>
            <Name item={item} matches={matches} />
            {item.where !== "" && <span className="canvas-find-where">{item.where}</span>}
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
