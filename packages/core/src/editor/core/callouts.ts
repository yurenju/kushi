import { panic } from "../../lib/result/index.ts";
import type { BlockLine } from "./blocks.ts";
import { type CalloutType, calloutMarkOf, quoteDepthOf } from "./line-description.ts";
import type { NoteText } from "./note-text.ts";

/**
 * A callout: a run of quote lines at least `depth` deep whose first line,
 * the title line, starts with `[!type]`. Lines `from` (the title) to `to`,
 * both included.
 */
export type Callout = CalloutType & {
  readonly depth: number;
  readonly from: number;
  readonly to: number;
};

/** A note's callouts, and which of them each line is in. */
export type NoteCallouts = {
  /** In the order of their title lines. */
  readonly all: readonly Callout[];
  /** For each line, the callouts it is in, outermost first. */
  readonly around: readonly (readonly Callout[])[];
};

const NONE: readonly Callout[] = [];

/**
 * The callouts of `note`, in one pass over it. A run of quote lines starts
 * where a line has more `>`s than the one before it and ends before the
 * first line with fewer; only its first line can be a title, so `[!type]`
 * further down is plain text. A line in a block (`blocks`, from
 * `scanBlocks`) is not a quote.
 */
export const scanCallouts = (
  note: NoteText,
  blocks: readonly (BlockLine | undefined)[],
): NoteCallouts => {
  const all: { callout: CalloutType; depth: number; from: number; to: number }[] = [];
  const inside: number[][] = [];
  let open: number[] = [];
  let above = 0;
  for (const [line, { text }] of note.lines.entries()) {
    const depth = blocks[line] === undefined ? quoteDepthOf(text) : 0;
    if (open.length > 0 && depth < above) {
      open = open.filter((index) => (all[index]?.depth ?? 0) <= depth);
    }
    const mark = depth > above ? calloutMarkOf(text) : undefined;
    if (mark !== undefined) {
      open = [...open, all.length];
      all.push({ callout: mark.callout, depth, from: line, to: line });
    }
    for (const index of open) {
      const callout = all[index];
      if (callout !== undefined) callout.to = line;
    }
    if (open.length > 0) inside[line] = open;
    above = depth;
  }
  const callouts = all.map(({ callout, depth, from, to }) => ({ ...callout, depth, from, to }));
  return {
    all: callouts,
    around: note.lines.map((_, line) => {
      const around = inside[line]?.map((index) => callouts[index] ?? panic(`no callout ${index}`));
      return around ?? NONE;
    }),
  };
};
