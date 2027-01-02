/** A box to type a name into over a canvas (白板), and what has it under it: 找卡片, and 加入筆記…. */
import {
  type FocusEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Point } from "@kushi/core/core/canvas/index.ts";
import { useBackCloses } from "../shell/back-closes.ts";
import { useComposition } from "../shell/composition.ts";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { t } from "../../lib/i18n/index.ts";
import { commonMessages } from "../common.messages.ts";

/** One of what was found, and how its row shows it. */
type PanelOption = { readonly id: string; readonly shows: ReactNode };

/**
 * It lies over the canvas and is no modal dialog, so that the canvas stays
 * in sight; a press or the focus anywhere else closes it. ↑↓ choose, Enter
 * or a click takes one, the first unless another is chosen.
 */
export const SearchPanel = (props: {
  readonly kind: "find" | "add";
  /** What a screen reader calls it, and its box. */
  readonly label: string;
  readonly placeholder: string;
  readonly listLabel: string;
  readonly box: RefObject<HTMLInputElement | null>;
  /** Where its top left corner is on the pane; at the top in the middle when undefined. */
  readonly at?: Point;
  /** What was found for what was last told to `onQuery`, the best first. */
  readonly options: readonly PanelOption[];
  /** What it says under the list; "" for nothing. */
  readonly says: string;
  /** What is typed changed, as of the last composition's end. */
  readonly onQuery: (query: string) => void;
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  /** It is about to go with the focus in it: gives that back. */
  readonly giveFocusBack: () => void;
}) => {
  const { options, box, onQuery, onChoose, onClose, giveFocusBack } = props;
  const ids = useId();
  const phone = usePhoneLayout();
  const panel = useRef<HTMLDivElement>(null);
  /** What the box shows, a composition in progress included. */
  const [typed, setTyped] = useState("");
  /** The id of the one chosen with the arrows, for as long as it is listed; else the first is. */
  const [picked, setPicked] = useState<string>();
  const filter = (value: string) => {
    onQuery(value);
    setPicked(undefined);
  };
  const { isComposing, isInputMethodKey, compositionProps } = useComposition(filter);
  const at = Math.max(
    0,
    options.findIndex(({ id }) => id === picked),
  );
  const current = options[at]?.id;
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
  useEffect(() => {
    if (current !== undefined) list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [current, at]);

  const step = (by: number) => {
    const next = options[Math.max(0, Math.min(options.length - 1, at + by))];
    if (next !== undefined) setPicked(next.id);
  };

  return (
    <div
      ref={panel}
      className="canvas-find"
      data-panel={props.kind}
      style={props.at === undefined ? undefined : { left: props.at.x, top: props.at.y }}
      role="search"
      aria-label={props.label}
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
          aria-label={props.label}
          aria-expanded={options.length > 0}
          aria-controls={`${ids}-list`}
          aria-autocomplete="list"
          aria-activedescendant={current === undefined ? undefined : optionId(at)}
          placeholder={props.placeholder}
          value={typed}
          spellCheck={false}
          autoComplete="off"
          data-1p-ignore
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
            {t(commonMessages.cancel)}
          </button>
        )}
      </div>
      <ul
        ref={list}
        id={`${ids}-list`}
        role="listbox"
        aria-label={props.listLabel}
        // What scrolls would be a Tab stop of its own.
        tabIndex={-1}
        className="canvas-find-list"
        // Keeps the focus in the box, so typing goes on.
        onMouseDown={(event) => event.preventDefault()}
      >
        {options.map(({ id, shows }, index) => (
          <li
            key={id}
            id={optionId(index)}
            role="option"
            className="canvas-find-option"
            aria-selected={index === at}
            data-finds={id}
            onClick={() => onChoose(id)}
          >
            {shows}
          </li>
        ))}
      </ul>
      {/* Always there: only what changes in it is read out. */}
      <p className="canvas-find-says" role="status">
        {props.says}
      </p>
    </div>
  );
};
