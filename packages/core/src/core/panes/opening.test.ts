import { describe, expect, test } from "vitest";
import {
  close,
  inUse,
  onePane,
  open,
  openIn,
  paneAt,
  type PaneItem,
  type PaneLayout,
  panesOf,
  shownIn,
  split,
  turnInto,
} from "./index.ts";

const file = (path: string): PaneItem => ({ kind: "file", path });
const tasks: PaneItem = { kind: "tasks" };

/** Panes side by side with `items`, by the IDs 1, 2, 4, 6…; the last is in use. */
const sideBySide = (first: PaneItem, ...rest: readonly PaneItem[]): PaneLayout =>
  rest.reduce((layout, item) => split(layout, inUse(layout).id, item, "row"), onePane(first));

const shown = (layout: PaneLayout) => panesOf(layout).map(shownIn);

describe("openIn", () => {
  test("takes the place of what the pane showed, and the pane is in use", () => {
    const layout = openIn(sideBySide(file("a.md"), file("b.md")), 1, file("c.md"));
    expect(shown(layout)).toEqual([file("c.md"), file("b.md")]);
    expect(inUse(layout).id).toBe(1);
  });

  test("a note open in another pane opens in this one too", () => {
    const layout = openIn(sideBySide(file("a.md"), file("b.md")), 2, file("a.md"));
    expect(shown(layout)).toEqual([file("a.md"), file("a.md")]);
    expect(inUse(layout).id).toBe(2);
  });

  test("so does a day with no note yet", () => {
    const day: PaneItem = { kind: "day", day: "2026-12-10" };
    expect(inUse(openIn(sideBySide(day, file("b.md")), 2, day)).id).toBe(2);
  });

  test("another canvas goes where there is a canvas, as only one is open at a time", () => {
    const layout = openIn(sideBySide(file("x.canvas"), file("b.md")), 2, file("y.canvas"));
    expect(shown(layout)).toEqual([file("y.canvas"), file("b.md")]);
    expect(inUse(layout).id).toBe(1);
  });

  test("the task page open already is shown where it is, at the task asked for", () => {
    const at: PaneItem = { kind: "tasks", params: { open: "t1" } };
    const layout = openIn(sideBySide(tasks, file("b.md")), 2, at);
    expect(shown(layout)).toEqual([at, file("b.md")]);
    expect(inUse(layout).id).toBe(1);
  });

  test("several panes may have nothing chosen", () => {
    const layout = openIn(sideBySide({ kind: "start" }, file("b.md")), 2, { kind: "start" });
    expect(shown(layout)).toEqual([{ kind: "start" }, { kind: "start" }]);
    expect(inUse(layout).id).toBe(2);
  });
});

describe("turnInto", () => {
  test("another thing takes the place in the pane, and the one in use stays", () => {
    const layout = turnInto(sideBySide(file("a.md"), file("b.md")), 1, file("c.md"));
    expect(shown(layout)).toEqual([file("c.md"), file("b.md")]);
    expect(inUse(layout).id).toBe(2);
  });

  test("what another pane has open stays there alone", () => {
    const layout = turnInto(sideBySide(file("a.md"), file("b.canvas")), 1, file("b.canvas"));
    expect(shown(layout)).toEqual([{ kind: "start" }, file("b.canvas")]);
    expect(inUse(layout).id).toBe(2);
  });

  test("what another pane has open is gone to there, from the pane in use", () => {
    const layout = turnInto(sideBySide(file("a.canvas"), file("b.md")), 2, file("a.canvas"));
    expect(shown(layout)).toEqual([file("a.canvas"), { kind: "start" }]);
    expect(inUse(layout).id).toBe(1);
  });

  test("a day turns into its note in each pane that has it", () => {
    const day: PaneItem = { kind: "day", day: "2026-12-10" };
    const layout = turnInto(turnInto(sideBySide(day, day), 1, file("a.md")), 2, file("a.md"));
    expect(shown(layout)).toEqual([file("a.md"), file("a.md")]);
    expect(inUse(layout).id).toBe(2);
  });

  test("a pane that is gone changes nothing", () => {
    const layout = close(sideBySide(file("a.md"), file("b.md")), 1);
    expect(turnInto(layout, 1, file("c.md"))).toBe(layout);
    expect(paneAt(open(layout, 2, file("c.md")), 1)).toBeUndefined();
  });
});
