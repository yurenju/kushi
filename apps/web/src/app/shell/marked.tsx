/** Names in a list of what was found, what was typed bold in them. */
import { markedPieces, type MatchRange } from "@kushi/core/core/links/index.ts";
import { splitExtension } from "@kushi/core/core/vault/index.ts";
import { MATCH_CLASS } from "../../editor/view/index.ts";

/** `text`, what matched in it bold. */
export const Marked = (props: {
  readonly text: string;
  readonly ranges: readonly MatchRange[];
  /** How each piece is written, when not as it is in `text`. */
  readonly write?: (piece: string) => string;
}) =>
  markedPieces(props.text, props.ranges).map(({ text, matched }, index) => {
    const written = props.write?.(text) ?? text;
    return matched ? (
      <mark key={index} className={MATCH_CLASS}>
        {written}
      </mark>
    ) : (
      written
    );
  });

/** A note's name, given without `.md`, or another file's with its extension faint, as every list of files has it. */
export const MarkedFileName = (props: {
  readonly name: string;
  readonly isNote: boolean;
  readonly ranges: readonly MatchRange[];
}) => {
  const { name, ranges } = props;
  const [base, extension] = props.isNote ? [name, ""] : splitExtension(name);
  if (extension === "") return <Marked text={name} ranges={ranges} />;
  const inName = ranges.map(({ from, to }) => ({ from, to: Math.min(to, base.length) }));
  const inExtension = ranges.map(({ from, to }) => ({
    from: from - base.length,
    to: to - base.length,
  }));
  return (
    <>
      <Marked text={base} ranges={inName} />
      <span className="file-name-ext">
        <Marked text={extension} ranges={inExtension} />
      </span>
    </>
  );
};
