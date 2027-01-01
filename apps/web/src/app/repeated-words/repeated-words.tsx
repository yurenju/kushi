import {
  memo,
  type ReactNode,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import type {
  RepeatedWord,
  RepeatedWordsOptions,
  WordPlace,
} from "@kushi/core/editor/core/index.ts";
import type { EditorView } from "../../editor/view/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "../icons.tsx";
import { usePaneSelf } from "../panes/panes.tsx";
import { usePhoneLayout } from "../shell/phone-layout.ts";
import { createMarkedWords, type LookedAt, type MarkedWords } from "./marked-words.ts";
import { AT_LEAST, loadOptions, storeOptions } from "./options.ts";
import { repeatedWordsMessages } from "./repeated-words.messages.ts";

/** A pane (窗格) narrower than this has no room for the list beside its text: it goes under it, as on a phone. */
const ROOM_BESIDE = 640;

/** Whether the list goes under the text in `place`. */
const useUnderText = (place: HTMLElement): boolean => {
  const phone = usePhoneLayout();
  const [narrow, setNarrow] = useState(() => place.clientWidth < ROOM_BESIDE);
  useLayoutEffect(() => {
    const resized = new ResizeObserver(() => setNarrow(place.clientWidth < ROOM_BESIDE));
    resized.observe(place);
    return () => resized.disconnect();
  }, [place]);
  return phone || narrow;
};

/**
 * 重複的字詞 of the note in `host`, for as long as it is on the page: marked
 * in the text, and listed beside it, or under it where that is narrow.
 */
export const RepeatedWords = (props: {
  /** What the note's editor is in. */
  readonly host: HTMLElement;
  /** That editor as it is now. */
  readonly view: () => EditorView | undefined;
}) => {
  const { host, view } = props;
  const { inUse } = usePaneSelf();
  const [marked] = useState(() => createMarkedWords({ host, view, inUse, options: loadOptions() }));
  useLayoutEffect(() => marked.start(), [marked]);
  const place = host.closest<HTMLElement>(".pane-place");
  if (place === null) return null;
  return createPortal(<Panel marked={marked} place={place} host={host} view={view} />, place);
};

const Panel = (props: {
  readonly marked: MarkedWords;
  readonly place: HTMLElement;
  readonly host: HTMLElement;
  readonly view: () => EditorView | undefined;
}) => {
  const { marked, place, host, view } = props;
  const [options, setOptions] = useState(loadOptions);
  const shown = useSyncExternalStore(marked.subscribe, marked.shown);
  const { lookedAt } = shown;
  // Typing goes before the list, which is long in a long note.
  const { words, length } = useDeferredValue(shown);
  const under = useUnderText(place);
  const isLookedAt = lookedAt !== undefined;
  useEffect(() => {
    host.toggleAttribute("data-word-looked-at", isLookedAt);
    return () => host.removeAttribute("data-word-looked-at");
  }, [host, isLookedAt]);
  const change = (next: RepeatedWordsOptions) => {
    setOptions(next);
    storeOptions(next);
    marked.setOptions(next);
  };
  const label = t(repeatedWordsMessages.panel);
  const within = (
    <div className="joined-buttons" role="group" aria-label={t(repeatedWordsMessages.within)}>
      {(["near", "all"] as const).map((one) => (
        <button
          key={one}
          type="button"
          aria-pressed={options.within === one}
          onClick={() => change({ ...options, within: one })}
        >
          {t(repeatedWordsMessages[one])}
        </button>
      ))}
    </div>
  );
  const step = lookedAt !== undefined && (
    <Step
      lookedAt={lookedAt}
      onStep={marked.step}
      onClose={(byKeyboard) => {
        marked.showAll();
        // The button that has the focus goes.
        if (byKeyboard) view()?.focus();
      }}
    />
  );
  const list = (
    <WordList
      words={words}
      length={under ? undefined : length}
      pressed={lookedAt?.kind === "word" ? lookedAt.key : undefined}
      marked={marked}
    />
  );
  if (under) {
    return (
      <section
        className="repeated-words-bar"
        aria-label={label}
        data-looked-at={isLookedAt}
        onPointerDown={keepSelection}
        onMouseDown={keepSelection}
      >
        <div className="repeated-words-head">{step || within}</div>
        {words.length === 0 ? <p>{t(repeatedWordsMessages.nothing)}</p> : list}
      </section>
    );
  }
  return (
    <>
      <aside className="repeated-words" aria-label={label}>
        <div className="repeated-words-head">
          {within}
          <select
            aria-label={t(repeatedWordsMessages.atLeastLabel)}
            value={options.atLeast}
            onChange={({ currentTarget }) =>
              change({ ...options, atLeast: Number(currentTarget.value) })
            }
          >
            {AT_LEAST.map((times) => (
              <option key={times} value={times}>
                {t(repeatedWordsMessages.atLeast, { count: times })}
              </option>
            ))}
          </select>
          <p role="status">
            {words.length === 0
              ? t(repeatedWordsMessages.nothing)
              : t(repeatedWordsMessages[options.within === "near" ? "foundNear" : "foundAll"], {
                  count: words.length,
                })}
          </p>
        </div>
        {list}
      </aside>
      {step}
    </>
  );
};

/** A press on a button leaves the focus and what is selected in the text, and no keyboard comes or goes. */
const keepSelection = (event: { readonly preventDefault: () => void }) => event.preventDefault();

/** 「〈詞〉 2 / 5」, ↑, ↓ and ✕. */
const Step = (props: {
  readonly lookedAt: LookedAt;
  readonly onStep: (by: 1 | -1) => void;
  readonly onClose: (byKeyboard: boolean) => void;
}) => {
  const { word, index, places } = props.lookedAt;
  const button = (name: string, icon: ReactNode, run: (byKeyboard: boolean) => void) => (
    <button
      type="button"
      aria-label={name}
      title={name}
      onClick={({ detail }) => run(detail === 0)}
    >
      {icon}
    </button>
  );
  return (
    <div className="word-step" onMouseDown={keepSelection}>
      <span aria-live="polite">
        {t(repeatedWordsMessages.place, {
          word,
          number: index + 1,
          total: places.length,
        })}
      </span>
      {button(t(repeatedWordsMessages.previous), <ChevronUpIcon />, () => props.onStep(-1))}
      {button(t(repeatedWordsMessages.next), <ChevronDownIcon />, () => props.onStep(1))}
      {button(t(repeatedWordsMessages.showAll), <CloseIcon />, props.onClose)}
    </div>
  );
};

/** Each word and how often it is in the note; with `length`, how long that is, where in it too. */
const WordList = memo(
  (props: {
    readonly words: readonly RepeatedWord[];
    readonly length: number | undefined;
    readonly pressed: string | undefined;
    readonly marked: MarkedWords;
  }) => {
    const { words, length, pressed, marked } = props;
    return (
      <ul className="repeated-words-list">
        {words.map(({ key, word, places, colour }) => (
          <li key={key}>
            <button
              type="button"
              aria-pressed={key === pressed}
              data-colour={colour + 1}
              onMouseDown={keepSelection}
              onPointerEnter={({ pointerType }) => {
                if (pointerType !== "touch") marked.pointAt(key);
              }}
              onPointerLeave={() => marked.pointAt(undefined)}
              onClick={() => marked.toggle(key)}
            >
              <span>{word}</span>
              <span className="repeated-words-times">
                {length === undefined
                  ? t.number(places.length)
                  : t(repeatedWordsMessages.times, { count: places.length })}
              </span>
              {length !== undefined && <Places places={places} length={length} />}
            </button>
          </li>
        ))}
      </ul>
    );
  },
);

/** Where in the note a word is: a line as long as the note is, with a stroke for each place. */
const Places = (props: { readonly places: readonly WordPlace[]; readonly length: number }) => (
  <svg viewBox="0 0 1000 1" preserveAspectRatio="none" aria-hidden="true">
    <path
      d={props.places
        .map(({ at }) => `M${5 + Math.round((990 * at) / Math.max(props.length, 1))} 0v1`)
        .join("")}
    />
  </svg>
);
