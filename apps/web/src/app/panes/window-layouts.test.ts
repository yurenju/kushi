// What two windows on one vault keep of their panes (窗格), both open at once.
// They share this page's sessionStorage, so only what the device keeps is looked at.
import { expect, test } from "vitest";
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

const file = (path: string): PaneItem => ({ kind: "file", path });
const START: PaneItem = { kind: "start" };
const names = (layout: PaneLayout) =>
  panesOf(layout).map((pane) => {
    const item = shownIn(pane);
    return item.kind === "file" ? item.path : item.kind;
  });

/** A window opened at `address`, the vault's `/` unless told. */
const openWindow = (address: PaneItem = START) => {
  const layouts = createWindowLayouts("筆記庫");
  const { layout } = layouts.start({ address, pane: undefined, entry: undefined });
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
