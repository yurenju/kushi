// What two windows on one vault keep of their panes (窗格), both open at once.
// They share this page's sessionStorage, so only what the device keeps is looked at.
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  onePane,
  open,
  type PaneItem,
  type PaneLayout,
  panesOf,
  shownIn,
  split,
} from "@kushi/core/core/panes/index.ts";
import { createWindowLayouts } from "./window-layouts.ts";

afterEach(() => vi.restoreAllMocks());

const file = (path: string): PaneItem => ({ kind: "file", path });
const START: PaneItem = { kind: "start" };
const names = (layout: PaneLayout) =>
  panesOf(layout).map((pane) => {
    const item = shownIn(pane);
    return item.kind === "file" ? item.path : item.kind;
  });

/** A window opened at `address`, the vault's `/` unless told, at an entry that says it is of the panes `of`. */
const openWindow = (address: PaneItem = START, of?: string) => {
  const layouts = createWindowLayouts("筆記庫", () => "2026-12-23");
  const pane = of === undefined ? undefined : 1;
  const { layout } = layouts.start({ address, pane, of, entry: undefined });
  return { layouts, layout };
};
/** What Kushi begins with, in a window that has kept nothing yet. */
const nextStart = () => {
  sessionStorage.clear();
  return names(openWindow().layout);
};
const TWO = split(onePane(file("甲.md")), 1, file("乙.md"), "row");
const later = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a window that goes does not put its panes over those changed since in another", async () => {
  const first = openWindow();
  first.layouts.changed(TWO, "k", "person");
  await later();
  // Begun with the first one's panes, or that one's tab duplicated.
  const second = openWindow();
  await later();
  first.layouts.changed(open(TWO, 1, file("丙.md")), "k", "person");
  await later();
  second.layouts.changed(second.layout, "k", "app");
  second.layouts.leaving();
  expect(nextStart()).toEqual(["丙.md", "乙.md"]);
});

test("what only follows a file is kept by the window whose panes are the last", async () => {
  const { layouts } = openWindow();
  layouts.changed(TWO, "k", "person");
  layouts.changed(open(TWO, 1, { kind: "day", day: "2026-12-10" }), "k", "app");
  expect(nextStart()).toEqual(["day", "乙.md"]);
});

test("an address opened by itself keeps nothing until the person changes the panes", async () => {
  openWindow().layouts.changed(TWO, "k", "person");
  sessionStorage.clear();
  const { layouts, layout } = openWindow(file("丁.md"));
  expect(names(layout)).toEqual(["丁.md"]);
  layouts.changed(open(layout, 1, file("丁二.md")), "k", "app");
  layouts.leaving();
  expect(nextStart()).toEqual(["甲.md", "乙.md"]);
  layouts.changed(layout, "k", "person");
  expect(nextStart()).toEqual(["丁.md"]);
});

test("left for another vault's, the panes stay as they were", () => {
  const { layouts } = openWindow();
  layouts.changed(TWO, "k", "person");
  layouts.pause();
  layouts.changed(onePane(START), "k", "person");
  layouts.leaving();
  expect(nextStart()).toEqual(["甲.md", "乙.md"]);
});

describe("an entry of the history", () => {
  test("is of the panes this window kept, and has them again, only when it says so", () => {
    const { layouts } = openWindow();
    layouts.changed(TWO, "k", "person");
    const mine = layouts.id();
    expect(names(openWindow(file("甲.md"), mine).layout)).toEqual(["甲.md", "乙.md"]);
    // Opened by itself since, and only followed: that is of panes never kept.
    const alone = openWindow(file("丙.md"));
    alone.layouts.changed(onePane(file("丙二.md")), "k2", "app");
    expect(names(openWindow(file("丙二.md"), alone.layouts.id()).layout)).toEqual(["丙二.md"]);
    // And those kept before are still there to go back to.
    expect(names(openWindow(file("甲.md"), mine).layout)).toEqual(["甲.md", "乙.md"]);
    // Changed by the person, they are the window's own from then on.
    alone.layouts.changed(split(onePane(file("丙二.md")), 1, file("丁.md"), "row"), "k2", "person");
    expect(names(openWindow(file("丙二.md"), alone.layouts.id()).layout)).toEqual([
      "丙二.md",
      "丁.md",
    ]);
  });
});

test("while an address is shown alone, files moved and deleted are so in the window's own panes too", () => {
  const { layouts } = openWindow();
  layouts.changed(split(TWO, 1, file("戊.md"), "row"), "k", "person");
  const mine = layouts.id();
  const alone = openWindow(file("丙.md"));
  alone.layouts.moved((path) => (path === "乙.md" ? "乙二.md" : path));
  alone.layouts.deleted("戊.md");
  localStorage.clear();
  expect(names(openWindow(file("甲.md"), mine).layout)).toEqual(["甲.md", "start", "乙二.md"]);
});

test("paused, they are kept as they were until then: where each pane is on a canvas too", () => {
  const board = split(onePane(file("板.canvas")), 1, file("板.canvas"), "row");
  const { layouts } = openWindow();
  layouts.changed(board, "k", "person");
  layouts.leftCanvas({ pane: 1, path: "板.canvas", view: { x: 5, y: 6, zoom: 1 } });
  layouts.pause();
  const next = openWindow();
  expect(next.layouts.canvasIn(1, "板.canvas")).toEqual({ x: 5, y: 6, zoom: 1 });
});

test("with storage full, the last panes there were are those to begin with here, and are kept once it is not", () => {
  const { layouts } = openWindow();
  layouts.changed(TWO, "k", "person");
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    // oxlint-disable-next-line kushi/no-throw -- simulates a full quota
    throw new DOMException("full", "QuotaExceededError");
  });
  layouts.changed(open(TWO, 1, file("丙.md")), "k", "person");
  const again = layouts.start({ address: START, pane: undefined, of: undefined, entry: undefined });
  expect(names(again.layout)).toEqual(["丙.md", "乙.md"]);
  full.mockRestore();
  layouts.changed(open(TWO, 1, file("丙二.md")), "k", "app");
  expect(nextStart()).toEqual(["丙二.md", "乙.md"]);
});
