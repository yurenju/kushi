/**
 * How the list of existing tasks (found-tasks.tsx) goes from one thing it
 * shows to the next (動態 in docs/design-system.md): on a computer each row to
 * its new place, in the phone layout one level out and the next in. Without
 * it, it cannot be seen what the list became.
 */
import { move, type Way, wantsLessMotion } from "../../lib/motion.ts";
import { LEAVING_ATTRIBUTE, pictureOf } from "../../lib/picture.ts";

/** How far over its place a row comes from, and goes to: --space-3. */
const NEAR = 12;

/** The animations under way in each list. */
const underWay = new WeakMap<HTMLElement, readonly Animation[]>();

const LEAVING = ".found-tasks-leaving";
const PAGE = `.found-tasks-page:not([${LEAVING_ATTRIBUTE}])`;

/** Has all in `list` be where it goes at once. */
export const settleFoundTasks = (list: HTMLElement): void => {
  for (const animation of underWay.get(list) ?? []) animation.cancel();
  underWay.delete(list);
  list.querySelector(LEAVING)?.replaceChildren();
  const page = list.querySelector<HTMLElement>(PAGE);
  page?.style.removeProperty("flex");
  page?.style.removeProperty("block-size");
};

const turnOf = (row: Element): string | undefined => {
  const chevron = row.querySelector(".found-task-fold svg");
  if (chevron === null) return undefined;
  const { rotate } = getComputedStyle(chevron);
  return rotate === "none" ? "0deg" : rotate;
};

/** A row as it is seen in the list, which may be on its way. */
type Seen = {
  readonly row: HTMLElement;
  /** Where what is in it starts, which is further in under a parent. */
  readonly x: number;
  readonly left: number;
  readonly width: number;
  readonly y: number;
  readonly opacity: number;
  readonly turn: string | undefined;
};

/** The rows of `list`, those still seen to go too, by what tells each from the others. */
const rowsSeen = (list: HTMLElement, from: DOMRect): Map<string, Seen> =>
  new Map(
    Array.from(list.querySelectorAll<HTMLElement>("[data-moves]"), (row) => {
      const { left, top } = row.getBoundingClientRect();
      const x = row.firstElementChild?.getBoundingClientRect().left ?? left;
      const seen = {
        row,
        x: x - from.left,
        left: left - from.left,
        width: row.offsetWidth,
        y: top - from.top,
        opacity: Number.parseFloat(getComputedStyle(row).opacity),
        turn: turnOf(row),
      };
      return [row.dataset["moves"] ?? "", seen];
    }),
  );

/** Has what goes stay gone until it is taken away, which may be a frame later. */
const holdEnd = (animation: Animation): Animation => {
  animation.effect?.updateTiming({ fill: "forwards" });
  return animation;
};

/** Moves the rows from where they were to where they are, and has those gone fade. */
const moveRows = (
  list: HTMLElement,
  leaving: Element,
  before: Map<string, Seen>,
  way: Way,
): readonly Animation[] => {
  const from = leaving.getBoundingClientRect();
  const now = rowsSeen(list, from);
  const coming = [...now].flatMap(([key, { row, x, y, turn }]) => {
    const was = before.get(key);
    if (was === undefined) {
      return [
        move(
          row,
          [
            { opacity: 0, translate: `0 ${-NEAR}px` },
            { opacity: 1, translate: "0 0" },
          ],
          way,
        ),
      ];
    }
    const chevron = row.querySelector(".found-task-fold svg");
    const turns = chevron !== null && was.turn !== undefined && was.turn !== turn;
    return [
      move(
        row,
        [
          { opacity: was.opacity, translate: `${was.x - x}px ${was.y - y}px` },
          { opacity: 1, translate: "0 0" },
        ],
        way,
      ),
      ...(turns ? [move(chevron, [{ rotate: was.turn }, { rotate: turn }], way)] : []),
    ];
  });
  const going = [...before].flatMap(([key, { row, left, width, y, opacity }]) => {
    if (now.has(key)) return [];
    const { picture } = pictureOf(row);
    Object.assign(picture.style, {
      position: "absolute",
      left: `${left}px`,
      top: `${y}px`,
      width: `${width}px`,
    });
    leaving.append(picture);
    const keyframes = [
      { opacity, translate: "0 0" },
      { opacity: 0, translate: `0 ${-NEAR}px` },
    ];
    return [holdEnd(move(picture, keyframes, way))];
  });
  return [...coming, ...going];
};

/**
 * Has `change`, drawn at once, be seen in `list`: rows going to their new
 * places, or, with `slides`, the whole of it out to one side and the next in
 * from the other. On its way already, it goes on from where it is.
 */
export const moveFoundTasks = (
  list: HTMLElement | null,
  change: () => void,
  { way, slides }: { readonly way: Way; readonly slides: boolean },
): void => {
  const leaving = list?.querySelector(LEAVING) ?? null;
  const page = list?.querySelector<HTMLElement>(PAGE) ?? null;
  if (list === null || leaving === null || page === null || wantsLessMotion()) {
    change();
    return;
  }
  const from = leaving.getBoundingClientRect();
  const was = list.getBoundingClientRect();
  const out = page.getBoundingClientRect().left - from.left;
  const pageWas = { height: page.offsetHeight, ...(slides ? pictureOf(page) : {}) };
  const rows = slides ? undefined : rowsSeen(list, from);
  settleFoundTasks(list);

  change();

  const next = list.querySelector<HTMLElement>(PAGE);
  if (!list.isConnected || next === null) return;
  const is = list.getBoundingClientRect();
  // As high as it ends up from the start: what it scrolls in would change with it.
  next.style.blockSize = `${next.offsetHeight}px`;
  next.style.flex = "none";
  const size = move(
    list,
    [
      { height: `${was.height}px`, top: `${was.top}px` },
      { height: `${is.height}px`, top: `${is.top}px` },
    ],
    way,
  );
  const inside = ((): readonly Animation[] => {
    if (rows !== undefined) return moveRows(list, leaving, rows, way);
    const { picture, scrollAlike } = pageWas;
    if (picture === undefined) return [];
    const side = way === "open" ? from.width : -from.width;
    picture.style.blockSize = `${pageWas.height}px`;
    leaving.append(picture);
    scrollAlike?.();
    return [
      holdEnd(move(picture, [{ translate: `${out}px 0` }, { translate: `${-side}px 0` }], way)),
      move(next, [{ translate: `${out + side}px 0` }, { translate: "0 0" }], way),
    ];
  })();
  const all = [size, ...inside];
  underWay.set(list, all);
  size.addEventListener("finish", () => {
    if (underWay.get(list) === all) settleFoundTasks(list);
  });
};
