/**
 * How much work one comparison may take, in steps of about the same length,
 * so that two very long texts are compared in a moment. What is left once it
 * is spent is compared more roughly.
 */
export type Budget = { steps: number };

/** Takes `steps` from `budget`; false, and none taken, where it has not that many left. */
export const spend = (budget: Budget, steps: number): boolean => {
  if (steps > budget.steps) return false;
  budget.steps -= steps;
  return true;
};

/** What is at `first` in one list goes with what is at `second` in the other. */
export type Pair = readonly [first: number, second: number];

/** Part of two lists: from `from`, and up to `to`, of each. */
type Range = { readonly from: Pair; readonly to: Pair };

/**
 * The pairs, in order, with the most weight in all. `weight` says how well
 * two go together, by their place in the range of `rows` and `columns`; at 0
 * they do not.
 */
export const heaviest = (
  rows: number,
  columns: number,
  weight: (row: number, column: number) => number,
): Pair[] => {
  const width = columns + 1;
  const best = new Float64Array((rows + 1) * width);
  const at = (row: number, column: number) => best[row * width + column] ?? 0;
  const weights = new Float32Array(rows * columns);
  for (let row = rows - 1; row >= 0; row -= 1) {
    for (let column = columns - 1; column >= 0; column -= 1) {
      const own = weight(row, column);
      weights[row * columns + column] = own;
      const together = own === 0 ? 0 : own + at(row + 1, column + 1);
      best[row * width + column] = Math.max(at(row + 1, column), at(row, column + 1), together);
    }
  }
  const pairs: Pair[] = [];
  let [row, column] = [0, 0];
  while (row < rows && column < columns) {
    const own = weights[row * columns + column] ?? 0;
    // Against rounding: the same sum may come out a hair apart.
    if (own > 0 && own + at(row + 1, column + 1) >= at(row, column) - 1e-4) {
      pairs.push([row, column]);
      row += 1;
      column += 1;
    } else if (at(row + 1, column) >= at(row, column + 1)) row += 1;
    else column += 1;
  }
  return pairs;
};

/** The pairs of those that are in `range` once in each list, as many as keep their order. */
const anchorsIn = (
  first: readonly string[],
  second: readonly string[],
  { from, to }: Range,
): Pair[] => {
  const places = new Map<string, { one: number; other: number; once: boolean }>();
  for (let at = from[0]; at < to[0]; at += 1) {
    const item = first[at] ?? "";
    const known = places.get(item);
    if (known === undefined) places.set(item, { one: at, other: -1, once: true });
    else known.once = false;
  }
  for (let at = from[1]; at < to[1]; at += 1) {
    const known = places.get(second[at] ?? "");
    if (known === undefined) continue;
    if (known.other >= 0) known.once = false;
    known.other = at;
  }
  // In the order of the first list; of these, the longest run that is in order in the second too.
  const pairs = [...places.values()].filter(({ other, once }) => once && other >= 0);
  /** By length of run less one, the pair one of that length can end with at the lowest place. */
  const ends: number[] = [];
  const before = new Int32Array(pairs.length).fill(-1);
  for (const [index, { other }] of pairs.entries()) {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((pairs[ends[middle] ?? 0]?.other ?? 0) < other) low = middle + 1;
      else high = middle;
    }
    if (low > 0) before[index] = ends[low - 1] ?? -1;
    ends[low] = index;
  }
  const run: Pair[] = [];
  for (let index = ends.at(-1) ?? -1; index >= 0; index = before[index] ?? -1) {
    const pair = pairs[index];
    if (pair !== undefined) run.push([pair.one, pair.other]);
  }
  return run.toReversed();
};

/** A range larger than this is split at its anchors before it is compared pair by pair. */
const COMPARED_WHOLE = 250_000;

/**
 * Which of `first` are in `second` too, in the same order: as many as there
 * can be, or, where that would take more than `budget`, fewer, but every
 * pair alike still.
 */
export const alike = (
  first: readonly string[],
  second: readonly string[],
  budget: Budget,
): Pair[] => {
  const found: Pair[] = [];
  const left: Range[] = [{ from: [0, 0], to: [first.length, second.length] }];
  for (let range = left.pop(); range !== undefined; range = left.pop()) {
    let [one, other] = range.from;
    let [oneEnd, otherEnd] = range.to;
    while (one < oneEnd && other < otherEnd && first[one] === second[other]) {
      found.push([one, other]);
      one += 1;
      other += 1;
    }
    while (one < oneEnd && other < otherEnd && first[oneEnd - 1] === second[otherEnd - 1]) {
      oneEnd -= 1;
      otherEnd -= 1;
      found.push([oneEnd, otherEnd]);
    }
    const [rows, columns] = [oneEnd - one, otherEnd - other];
    if (rows === 0 || columns === 0) continue;
    if (rows * columns <= COMPARED_WHOLE && spend(budget, rows * columns)) {
      const [top, start] = [one, other];
      const pairs = heaviest(rows, columns, (row, column) =>
        first[top + row] === second[start + column] ? 1 : 0,
      );
      for (const [row, column] of pairs) found.push([top + row, start + column]);
      continue;
    }
    const rest: Range = { from: [one, other], to: [oneEnd, otherEnd] };
    const anchors = spend(budget, rows + columns) ? anchorsIn(first, second, rest) : [];
    if (anchors.length === 0) continue;
    let from: Pair = rest.from;
    for (const anchor of anchors) {
      found.push(anchor);
      left.push({ from, to: anchor });
      from = [anchor[0] + 1, anchor[1] + 1];
    }
    left.push({ from, to: rest.to });
  }
  return found.toSorted(([one], [other]) => one - other);
};
