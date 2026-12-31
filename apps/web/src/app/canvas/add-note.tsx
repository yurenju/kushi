/** 加入筆記… (Canvas in docs/design-system.md): choosing a note, or another file, to put on a canvas (白板), and the place it goes to. */
import { type RefObject, useMemo, useState } from "react";
import {
  type Canvas,
  type FileCard,
  type Rect,
  rectToScreen,
  type Size,
  vaultFileAt,
  type View,
} from "@kushi/core/core/canvas/index.ts";
import { createLinkSearch, type VaultFiles } from "@kushi/core/core/links/index.ts";
import { isNote, type NotePath, parseNotePath } from "@kushi/core/core/vault/index.ts";
import { FoundPlace } from "../shell/found-place.tsx";
import { MarkedFileName } from "../shell/marked.tsx";
import { useVaultListing } from "../vault/vault-listing.ts";
import { useNoteFinder } from "../shell/note-finder.ts";
import { SearchPanel } from "./search-panel.tsx";
import { t } from "../../lib/i18n/index.ts";
import { canvasMessages } from "./canvas.messages.ts";

/** Its size and how far it keeps from what is around it, in pixels, as the styles have them. */
const PANEL: Size = { width: 340, height: 360 };
const GAP = 12;

/** Where the panel lies on a pane of `size`, with the new card at `card`: right of it, or left where there is no room; the card stays in sight if it can. */
const besideOf = (card: Rect, size: Size): { readonly x: number; readonly y: number } => {
  const within = (at: number, room: number) => Math.max(GAP, Math.min(at, room - GAP));
  const right = card.x + card.width + GAP;
  const left = card.x - GAP - PANEL.width;
  const fits = right + PANEL.width + GAP <= size.width;
  return {
    x: within(fits ? right : left, size.width - PANEL.width),
    y: within(card.y, size.height - PANEL.height),
  };
};

/** The files of the vault that have a card on `canvas`. */
const filesOn = (canvas: Canvas, files: VaultFiles | undefined): ReadonlySet<NotePath> =>
  new Set(
    canvas.nodes.flatMap((node) => {
      const path =
        node.kind === "file" && files !== undefined ? vaultFileAt(files, node.file) : undefined;
      return path === undefined ? [] : [path];
    }),
  );

/**
 * The open panel: notes and canvases by name, as 快速切換 finds them, and
 * under them images and the other files, which can be put on the canvas as
 * well; those on the canvas already said to be.
 */
export const AddNote = (props: {
  readonly canvas: Canvas;
  /** The canvas's own file, which it does not offer. */
  readonly self: NotePath;
  /** The card to come, its file not chosen yet; the panel goes beside it. */
  readonly place: Rect;
  readonly view: View;
  readonly size: Size;
  readonly box: RefObject<HTMLInputElement | null>;
  readonly onChoose: (path: NotePath) => void;
  readonly onClose: () => void;
  readonly giveFocusBack: () => void;
}) => {
  const { canvas, self, size } = props;
  const listing = useVaultListing();
  const [times] = useState(listing.modifiedNow);
  const { files, find } = useNoteFinder(self, times);
  const [query, setQuery] = useState("");
  const others = useMemo(
    () =>
      files === undefined ? undefined : createLinkSearch(files, { only: "others", written: times }),
    [files, times],
  );
  const found = useMemo(() => {
    const notes = find(query).filter(({ target }) => target.path !== self);
    // Apart, so that many notes of a name leave room for the images of it.
    return query.trim() === "" ? notes : [...notes, ...(others?.search(query) ?? [])];
  }, [find, others, query, self]);
  const on = useMemo(() => filesOn(canvas, files), [canvas, files]);
  // It stays put while the canvas is moved under it.
  const [card] = useState(() => rectToScreen(props.view, props.place));
  return (
    <SearchPanel
      kind="add"
      label={t(canvasMessages.addNote)}
      placeholder={t(canvasMessages.addNoteHint)}
      listLabel={t(canvasMessages.addNoteList)}
      box={props.box}
      at={besideOf(card, size)}
      options={found.map(({ target: { path }, name, nameMatches, folderMatches, fileName }) => ({
        id: path,
        shows: (
          <>
            <span>
              <span className="canvas-find-name">
                <MarkedFileName name={name.text} isNote={isNote(path)} ranges={nameMatches} />
              </span>
              <FoundPlace
                className="canvas-find-folder"
                path={path}
                folderMatches={folderMatches}
                fileName={fileName}
              />
            </span>
            {on.has(path) && (
              <span className="canvas-find-where">{t(canvasMessages.alreadyOn)}</span>
            )}
          </>
        ),
      }))}
      says={
        files === undefined
          ? t(canvasMessages.listing)
          : found.length === 0
            ? t(canvasMessages.noNoteFound)
            : ""
      }
      onQuery={setQuery}
      onChoose={(id) => {
        const path = parseNotePath(id);
        if (path._tag === "Ok") props.onChoose(path.value);
      }}
      onClose={props.onClose}
      giveFocusBack={props.giveFocusBack}
    />
  );
};

/** Where the card would be, on the canvas's layer. */
export const CardPlace = ({
  rect: { x, y, width, height },
}: {
  readonly rect: FileCard["rect"];
}) => (
  <div className="canvas-place" style={{ left: x, top: y, width, height }} aria-hidden="true" />
);
