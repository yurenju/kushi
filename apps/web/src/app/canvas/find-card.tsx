/** 找卡片 (Canvas in docs/design-system.md): a box over a canvas (白板) to find a card or a group in by name. */
import {
  type FocusEvent,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type Canvas, createCanvasSearch, type Findable } from "@kushi/core/core/canvas/index.ts";
import { shortcutLabel } from "@kushi/core/core/keyboard/index.ts";
import { platform } from "../../editor/view/index.ts";
import { SearchIcon } from "../icons.tsx";
import { useBackCloses } from "../shell/back-closes.ts";
import { useComposition } from "../shell/composition.ts";
import { Marked, MarkedFileName } from "../shell/marked.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";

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

/**
 * The open panel: the box, and under it what on `canvas` has the name typed,
 * nothing until something is. It lies over the canvas and is no modal
 * dialog, so that the canvas stays in sight; a press or the focus anywhere
 * else closes it.
 */
export const FindCard = (props: {
  readonly canvas: Canvas;
  /** Where to put the focus when it is asked for again. */
  readonly box: RefObject<HTMLInputElement | null>;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  /** It is about to go with the focus in it: gives that back. */
  readonly giveFocusBack: () => void;
}) => {
  const { canvas, box, onChoose, onClose, giveFocusBack } = props;
  const ids = useId();
  const phone = usePhoneLayout();
  const panel = useRef<HTMLDivElement>(null);
  const search = useMemo(() => createCanvasSearch(canvas), [canvas]);
  /** What the box shows, a composition in progress included. */
  const [typed, setTyped] = useState("");
  /** What the list is of: what was typed, as of the last composition's end. */
  const [query, setQuery] = useState("");
  /** The id of the one chosen with the arrows, for as long as it is listed; else the first is. */
  const [picked, setPicked] = useState<string>();
  const filter = (value: string) => {
    setQuery(value);
    setPicked(undefined);
  };
  const { isComposing, isInputMethodKey, compositionProps } = useComposition(filter);
  const { found, total } = useMemo(() => search.search(query), [search, query]);
  const at = Math.max(
    0,
    found.findIndex(({ item }) => item.id === picked),
  );
  const current = found[at]?.item.id;
  const optionId = (index: number) => `${ids}-option-${index}`;
  useBackCloses(onClose);

  useEffect(() => {
    const onPress = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || panel.current?.contains(target) === true) return;
      // Not one in a dialog over the page, such as the quick switcher, which comes back here.
      if (target.closest("dialog") === null) onClose();
    };
    // Before what is pressed takes the focus.
    document.addEventListener("pointerdown", onPress, { capture: true });
    return () => document.removeEventListener("pointerdown", onPress, { capture: true });
  }, [onClose]);

  useLayoutEffect(() => {
    const element = panel.current;
    return () => {
      if (element?.contains(document.activeElement) === true) giveFocusBack();
    };
  }, [giveFocusBack]);

  const list = useRef<HTMLUListElement>(null);
  const chosen = found[at];
  useEffect(() => {
    if (chosen !== undefined) list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [chosen, at]);

  const step = (by: number) => {
    const next = found[Math.max(0, Math.min(found.length - 1, at + by))];
    if (next !== undefined) setPicked(next.item.id);
  };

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
    <div
      ref={panel}
      className="canvas-find"
      role="search"
      aria-label="找卡片"
      onBlur={({ relatedTarget }: FocusEvent) => {
        // Nowhere, as when the window loses it, or in a dialog, it comes back.
        if (!(relatedTarget instanceof Element) || relatedTarget.closest("dialog") !== null) return;
        if (panel.current?.contains(relatedTarget) !== true) onClose();
      }}
      onKeyDown={(event) => {
        // An input method's keys pick its candidates.
        if (isInputMethodKey(event) || event.key !== "Escape") return;
        event.preventDefault();
        onClose();
      }}
    >
      <div className="canvas-find-head">
        <input
          ref={box}
          className="canvas-find-box"
          type="text"
          role="combobox"
          aria-label="找卡片"
          aria-expanded={found.length > 0}
          aria-controls={`${ids}-list`}
          aria-autocomplete="list"
          aria-activedescendant={current === undefined ? undefined : optionId(at)}
          placeholder="輸入筆記、檔案或群組的名稱"
          value={typed}
          spellCheck={false}
          autoComplete="off"
          enterKeyHint="go"
          onChange={(event) => {
            setTyped(event.currentTarget.value);
            if (!isComposing()) filter(event.currentTarget.value);
          }}
          {...compositionProps}
          onKeyDown={(event) => {
            if (isInputMethodKey(event)) return;
            const keys: Record<string, (() => void) | undefined> = {
              ArrowDown: () => step(1),
              ArrowUp: () => step(-1),
              Enter: () => {
                if (current !== undefined) onChoose(current);
              },
            };
            const action = keys[event.key];
            if (action === undefined) return;
            event.preventDefault();
            action();
          }}
        />
        {phone && (
          <button type="button" className="quick-switcher-cancel" onClick={onClose}>
            取消
          </button>
        )}
      </div>
      <ul
        ref={list}
        id={`${ids}-list`}
        role="listbox"
        aria-label="找到的卡片和群組"
        // What scrolls would be a Tab stop of its own.
        tabIndex={-1}
        className="canvas-find-list"
        // Keeps the focus in the box, so typing goes on.
        onMouseDown={(event) => event.preventDefault()}
      >
        {found.map(({ item, matches }, index) => (
          <li
            key={item.id}
            id={optionId(index)}
            role="option"
            className="canvas-find-option"
            aria-selected={index === at}
            data-finds={item.id}
            onClick={() => onChoose(item.id)}
          >
            <Name item={item} matches={matches} />
            {item.detail !== "" && <span className="canvas-find-detail">{item.detail}</span>}
          </li>
        ))}
      </ul>
      {/* Always there: only what changes in it is read out. */}
      <p className="canvas-find-says" role="status">
        {says}
      </p>
    </div>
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
