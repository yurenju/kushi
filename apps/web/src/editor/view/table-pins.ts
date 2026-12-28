import {
  CELL_CLASS,
  LINE_CLASS,
  TABLE_CLASS,
  TABLE_SCROLL_CLASS,
  TABLE_SOURCE_ATTRIBUTE,
} from "./dom-position.ts";

/**
 * Set on a table whose columns do not all fit, to how its first one is drawn:
 * `narrow`, no wider than a third of what is seen of the table; `pinned`, that
 * and staying where it is as the others scroll. `narrow` alone is a table that
 * fits once its first column is that narrow.
 */
const FIRST_COLUMN_ATTRIBUTE = "data-first-column";

export type TablePins = {
  /** Has the tables the line elements `lines` are in looked after from now on. */
  readonly follow: (lines: readonly Element[]) => void;
  readonly destroy: () => void;
};

const scrolls = (table: HTMLElement): boolean => {
  const scroller = table.querySelector(`.${TABLE_SCROLL_CLASS}`);
  return scroller !== null && scroller.scrollWidth > scroller.clientWidth;
};

/** What a table's columns are pinned by: another size of it, or of its scroller, may need another look. */
const sizeOf = (table: HTMLElement): string => {
  const scroller = table.querySelector(`.${TABLE_SCROLL_CLASS}`);
  return [table.offsetHeight, scroller?.clientWidth, scroller?.scrollWidth].join(" ");
};

/**
 * Pins the first column of those of `tables` that scroll sideways, and of no
 * other. Returns whether that changed any. All are read before any is changed,
 * so the page is laid out a few times, and not that for each; one that fits,
 * as it did before, is not touched.
 */
const pin = (tables: readonly HTMLElement[]): boolean => {
  const looked = tables.filter(
    (table) => table.hasAttribute(FIRST_COLUMN_ATTRIBUTE) || scrolls(table),
  );
  const before = looked.map((table) => table.getAttribute(FIRST_COLUMN_ATTRIBUTE));
  for (const table of looked) table.removeAttribute(FIRST_COLUMN_ATTRIBUTE);
  const wide = looked.filter(scrolls);
  for (const table of wide) table.setAttribute(FIRST_COLUMN_ATTRIBUTE, "narrow");
  const pinned = wide.filter(scrolls);
  for (const table of pinned) table.setAttribute(FIRST_COLUMN_ATTRIBUTE, "pinned");
  return looked.some(
    (table, index) => table.getAttribute(FIRST_COLUMN_ATTRIBUTE) !== before[index],
  );
};

/**
 * Keeps the first column of each table in `root` that scrolls sideways where
 * it is (see `FIRST_COLUMN_ATTRIBUTE`), as what is in the table and the room
 * for it change. `changed` is called after a table drawn before starts or
 * stops scrolling.
 */
export const attachTablePins = (root: HTMLElement, changed: () => void = () => {}): TablePins => {
  /** The tables looked after, by what tells of their sizes. */
  const tables = new Map<Element, HTMLElement>();
  /** The size each was pinned at; none for one not pinned since it was drawn, or was its source. */
  const sizes = new WeakMap<HTMLElement, string>();
  const due = new Set<HTMLElement>();
  let frame: number | undefined;

  const pinNow = (each: Iterable<HTMLElement>): boolean => {
    const now = Array.from(each).filter((table) => sizes.get(table) !== sizeOf(table));
    const isChanged = pin(now);
    for (const table of now) sizes.set(table, sizeOf(table));
    return isChanged;
  };

  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const table = tables.get(target);
      if (table === undefined) continue;
      if (!root.contains(table)) {
        observer.unobserve(target);
        tables.delete(target);
      } else if (table.hasAttribute(TABLE_SOURCE_ATTRIBUTE)) {
        sizes.delete(table);
      } else {
        due.add(table);
      }
    }
    // Not at once: pinning changes the sizes observed, which the browser reports as an error.
    if (due.size > 0) frame ??= requestAnimationFrame(pinDue);
  });
  const pinDue = () => {
    frame = undefined;
    const now = Array.from(due).filter(
      (table) =>
        root.contains(table) &&
        table.offsetWidth > 0 &&
        !table.hasAttribute(TABLE_SOURCE_ATTRIBUTE),
    );
    due.clear();
    if (pinNow(now)) changed();
  };

  return {
    follow: (lines) => {
      const added = new Set<HTMLElement>();
      for (const line of lines) {
        const scroller = line.closest(`.${TABLE_SCROLL_CLASS}`);
        const table = scroller?.closest<HTMLElement>(`.${TABLE_CLASS}`);
        if (scroller == null || table == null) continue;
        if (!tables.has(scroller)) {
          for (const element of [scroller, ...scroller.children]) {
            tables.set(element, table);
            observer.observe(element);
          }
        }
        if (table.hasAttribute(TABLE_SOURCE_ATTRIBUTE)) continue;
        if (!sizes.has(table)) {
          added.add(table);
        } else if (table.getAttribute(FIRST_COLUMN_ATTRIBUTE) === "narrow") {
          // It may fit without that now, its size being the same.
          sizes.delete(table);
          due.add(table);
          frame ??= requestAnimationFrame(pinDue);
        }
      }
      // Pinned by the time they are first seen.
      if (added.size > 0 && root.isConnected) pinNow(added);
    },
    destroy: () => {
      observer.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    },
  };
};

/**
 * Where in the window the pinned first column ends that may be over `cell`;
 * undefined for a cell in that column, and in a table without one.
 */
export const pinnedEndBeside = (cell: Element): number | undefined => {
  const first = cell.closest(`.${LINE_CLASS}`)?.querySelector(`.${CELL_CLASS}`);
  return first == null ||
    first === cell ||
    cell.closest(`[${FIRST_COLUMN_ATTRIBUTE}="pinned"]`) === null
    ? undefined
    : first.getBoundingClientRect().right;
};
