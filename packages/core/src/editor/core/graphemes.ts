const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Grapheme boundaries of `text`, including 0 and `text.length`. */
export const boundaries = (text: string): number[] => [
  ...Array.from(graphemes.segment(text), (segment) => segment.index),
  text.length,
];
