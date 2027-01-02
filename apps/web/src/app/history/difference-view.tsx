import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Block, Difference, Piece } from "@kushi/core/core/differences/index.ts";
import { unreachable } from "@kushi/core/lib/result/index.ts";
import { t } from "../../lib/i18n/index.ts";
import { historyMessages } from "./history.messages.ts";

/** How many paragraphs are drawn at first, and with each 顯示更多: a browser draws so many at once. */
const DRAWN = 400;

/** Said by a screen reader around words that came or went: they have no other way to be told. It is not copied with them. */
const Said = (props: { readonly children: string }) => (
  <span className="visually-hidden history-said">{props.children}</span>
);

/** `text` as what it is of the difference. */
const Change = (props: { readonly kind: Piece["kind"]; readonly text: string }) => {
  const { kind, text } = props;
  if (kind === "same") return text;
  const Mark = kind === "added" ? "ins" : "del";
  return (
    <Mark>
      <Said>{t(kind === "added" ? historyMessages.sayAdded : historyMessages.sayDeleted)}</Said>
      {text}
      <Said>{t(historyMessages.sayEnd)}</Said>
    </Mark>
  );
};

/** One paragraph, or one button, of the difference; `of` is the block it is from, `at` which of that it is. */
type Row = { readonly of: number; readonly at: number; readonly draw: (key: string) => ReactNode };

const Paragraph = (props: {
  readonly kind: Block["kind"];
  readonly apart: boolean;
  readonly children: ReactNode;
}) => (
  <p data-kind={props.kind} data-apart={props.apart || undefined}>
    {props.children}
  </p>
);

const rowsOf = (
  block: Block,
  of: number,
  /** Whether the paragraphs that did not change are all shown. */
  open: boolean,
  onOpen: () => void,
): readonly Row[] => {
  const row = (draw: Row["draw"], at = 0): Row => ({ of, at, draw });
  switch (block.kind) {
    case "same": {
      const shown = block.lines.flatMap((text, index) =>
        text === "" ? [] : [{ text, apart: block.lines[index - 1] === "" }],
      );
      if (shown.length > 1 && !open) {
        return [
          row((key) => (
            <button key={key} type="button" className="history-fold" onClick={onOpen}>
              {t(historyMessages.unchanged, { count: shown.length })}
            </button>
          )),
        ];
      }
      return shown.map(({ text, apart }, at) =>
        row(
          (key) => (
            <Paragraph key={key} kind="same" apart={apart}>
              {text}
            </Paragraph>
          ),
          at,
        ),
      );
    }
    case "changed":
      return [
        row((key) => (
          <Paragraph key={key} kind="changed" apart={block.apart}>
            {block.pieces.map((piece, index) => (
              <Change key={index} {...piece} />
            ))}
          </Paragraph>
        )),
      ];
    case "added":
    case "deleted":
      return [
        row((key) => (
          <Paragraph key={key} kind={block.kind} apart={block.apart}>
            <Change kind={block.kind} text={block.text} />
          </Paragraph>
        )),
      ];
    case "blank":
      return [
        row((key) => (
          <Paragraph key={key} kind="blank" apart>
            {t(
              block.change === "added" ? historyMessages.blankAdded : historyMessages.blankDeleted,
              { count: block.count },
            )}
          </Paragraph>
        )),
      ];
    default:
      return unreachable(block);
  }
};

/**
 * What changed between two versions of a note, as its Markdown source: old
 * and new words in the same paragraph, and paragraphs that did not change
 * folded until they are asked for.
 */
export const DifferenceView = (props: { readonly difference: Difference }) => {
  const { blocks } = props.difference;
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [drawn, setDrawn] = useState(DRAWN);
  const element = useRef<HTMLDivElement>(null);
  /** The row that takes the focus of the button it is in place of, counted from the first. */
  const [focused, setFocused] = useState<number | undefined>(undefined);
  useEffect(() => {
    const row = focused === undefined ? undefined : element.current?.children[focused];
    if (!(row instanceof HTMLElement)) return;
    if (row.tabIndex < 0) row.tabIndex = -1;
    row.focus({ preventScroll: true });
  }, [focused]);

  const rows = blocks.flatMap((block, index) =>
    rowsOf(block, index, open.has(index), () => {
      setFocused(rows.findIndex(({ of }) => of === index));
      setOpen((last) => new Set(last).add(index));
    }),
  );
  return (
    <div ref={element} className="history-difference">
      {rows.slice(0, drawn).map(({ of, at, draw }) => draw(`${of} ${at}`))}
      {rows.length > drawn && (
        <button
          type="button"
          className="button"
          onClick={() => {
            setFocused(drawn);
            setDrawn(drawn + DRAWN);
          }}
        >
          {t(historyMessages.showMore)}
        </button>
      )}
    </div>
  );
};
