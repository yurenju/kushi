import { describe, expect, test } from "vitest";
import {
  arrive,
  close,
  type Entry,
  inUse,
  type NodeId,
  onePane,
  type PaneItem,
  panesOf,
  pushed,
  shownIn,
  split,
  startAt,
  type Steps,
  use,
} from "./index.ts";

const file = (path: string): PaneItem => ({ kind: "file", path });

/** The browser's history as the app has it: an address for each entry, which follows the pane in use. */
const browser = (first: PaneItem) => {
  let steps: Steps = startAt(onePane(first), 0);
  let entries: Entry[] = [{ index: 0, item: first, pane: 1, follows: false }];
  const last = () => entries[steps.index] ?? entries[0];
  const follow = () => {
    const pane = inUse(steps.layout);
    const at = last();
    if (at === undefined || shownIn(pane) === at.item) return;
    const entry = { index: at.index, item: shownIn(pane), pane: pane.id, follows: true };
    entries[at.index] = entry;
    steps = arrive(steps, entry);
  };
  const change = (next: (layout: Steps["layout"]) => Steps["layout"]) => {
    steps = { ...steps, layout: next(steps.layout) };
    follow();
  };
  return {
    /** Opens `path` in the pane in use, or in `pane`. */
    open: (path: string, pane: NodeId = inUse(steps.layout).id) => {
      const entry = { index: steps.index + 1, item: file(path), pane, follows: false };
      entries = [...entries.slice(0, entry.index), entry];
      steps = arrive(pushed(steps, entry.index), entry);
      follow();
    },
    go: (by: number) => {
      const entry = entries[steps.index + by];
      if (entry === undefined) return;
      steps = arrive(steps, entry);
      follow();
    },
    beside: (path: string) =>
      change((layout) => split(layout, inUse(layout).id, file(path), "row")),
    use: (id: NodeId) => change((layout) => use(layout, id)),
    close: (id: NodeId) => change((layout) => close(layout, id)),
    /** What each pane shows, the one in use with a `*`, and how many entries there are. */
    seen: () =>
      `${panesOf(steps.layout)
        .map((pane) => {
          const item = shownIn(pane);
          const name = item.kind === "file" ? item.path : item.kind;
          return pane === inUse(steps.layout) ? `${name}*` : name;
        })
        .join(" ")} (${entries.length})`,
    address: () => last()?.item,
  };
};

test("back and forward change the pane that was changed, and have it in use", () => {
  const app = browser(file("a1"));
  app.beside("b1");
  app.use(1);
  expect(app.seen()).toBe("a1* b1 (1)");
  app.open("a2");
  app.use(2);
  app.open("b2");
  expect(app.seen()).toBe("a2 b2* (3)");
  app.go(-1);
  expect(app.seen()).toBe("a2 b1* (3)");
  app.go(-1);
  expect(app.seen()).toBe("a1* b1 (3)");
  expect(app.address()).toEqual(file("a1"));
  app.go(1);
  expect(app.seen()).toBe("a2* b1 (3)");
  app.go(1);
  expect(app.seen()).toBe("a2 b2* (3)");
});

test("back over several entries at once takes each change back", () => {
  const app = browser(file("a1"));
  app.beside("b1");
  app.open("b2");
  app.open("a2", 1);
  app.go(-2);
  expect(app.seen()).toBe("a1 b1* (3)");
  app.go(2);
  expect(app.seen()).toBe("a2* b2 (3)");
});

test("back to a change in a pane that is closed opens what it showed in the one in use, and no pane", () => {
  const app = browser(file("a1"));
  app.beside("b1");
  app.open("b2");
  app.close(2);
  expect(app.seen()).toBe("a1* (2)");
  app.go(-1);
  expect(app.seen()).toBe("b1* (2)");
  app.go(1);
  expect(app.seen()).toBe("b2* (2)");
});

test("back where another pane was used since does not touch that one", () => {
  const app = browser(file("a1"));
  app.beside("b1");
  app.open("b2");
  app.go(-1);
  app.use(1);
  app.go(1);
  expect(app.seen()).toBe("a1 b2* (2)");
  app.go(-1);
  expect(app.seen()).toBe("a1 b1* (2)");
});

test("opened after going back, a thing is a change of its own", () => {
  const app = browser(file("a1"));
  app.beside("b1");
  app.open("a2", 1);
  app.go(-1);
  app.use(2);
  app.open("a2");
  expect(app.seen()).toBe("a1 a2* (2)");
  app.go(-1);
  expect(app.seen()).toBe("a1 b1* (2)");
});

test("an address put in place of another opens in its pane", () => {
  const steps = startAt(split(onePane(file("a1")), 1, file("b1"), "row"), 3);
  const entry = { index: 3, item: file("c"), pane: undefined, follows: false };
  const arrived = arrive(steps, entry);
  expect(panesOf(arrived.layout).map(shownIn)).toEqual([file("a1"), file("c")]);
});

test("entries from before the page was loaded again open in the pane they name, if it is there", () => {
  const steps = startAt(split(onePane(file("a1")), 1, file("b1"), "row"), 3);
  const back = arrive(steps, { index: 2, item: file("a0"), pane: 1, follows: true });
  expect(panesOf(back.layout).map(shownIn)).toEqual([file("a0"), file("b1")]);
  expect(inUse(back.layout).id).toBe(1);
  const gone = arrive(steps, { index: 2, item: file("a0"), pane: 9, follows: true });
  expect(panesOf(gone.layout).map(shownIn)).toEqual([file("a1"), file("a0")]);
});

describe("over a step from before the page was loaded again", () => {
  // The first pane opened c, the second was used after it, and the page was loaded again.
  const loaded = startAt(split(onePane(file("c")), 1, file("b"), "row"), 1);
  const seen = ({ layout }: Steps) =>
    panesOf(layout).map((pane) => (pane === inUse(layout) ? [shownIn(pane)] : shownIn(pane)));

  test("back, then forward brings back what it opened, though the address there is of another pane", () => {
    const back = arrive(loaded, { index: 0, item: file("a"), pane: 1, follows: true });
    expect(seen(back)).toEqual([[file("a")], file("b")]);
    const forward = arrive(back, { index: 1, item: file("b"), pane: 2, follows: true });
    expect(seen(forward)).toEqual([[file("c")], file("b")]);
  });

  test("back over several at once, what was there is back with the last of them", () => {
    const later = { ...loaded, index: 2 };
    const back = arrive(later, { index: 0, item: file("a"), pane: 1, follows: true });
    const between = arrive(back, { index: 1, item: file("a1"), pane: 1, follows: false });
    expect(seen(between)).toEqual([[file("a1")], file("b")]);
    const forward = arrive(between, { index: 2, item: file("b"), pane: 2, follows: true });
    expect(seen(forward)).toEqual([[file("c")], file("b")]);
  });

  test("back to what the pane shows already, forward is by the address, as nothing else is known", () => {
    const back = arrive(loaded, { index: 0, item: file("b"), pane: 2, follows: true });
    expect(seen(back)).toEqual([file("c"), [file("b")]]);
    const forward = arrive(back, { index: 1, item: file("c"), pane: 1, follows: false });
    expect(seen(forward)).toEqual([[file("c")], file("b")]);
  });
});
