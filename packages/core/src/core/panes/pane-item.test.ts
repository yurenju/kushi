import { expect, test } from "vitest";
import { mayBeTwice, type PaneItem } from "./index.ts";

test.each<PaneItem>([
  { kind: "file", path: "a.md" },
  { kind: "file", path: "b.canvas" },
  { kind: "day", day: "2026-12-10" },
  { kind: "tasks" },
  { kind: "settings" },
  { kind: "activity" },
])("%o may be in a second pane", (item) => {
  expect(mayBeTwice(item)).toBe(true);
});

test.each<PaneItem>([{ kind: "start" }, { kind: "notFound" }, { kind: "folder", path: "f" }])(
  "%o is nothing to have twice",
  (item) => {
    expect(mayBeTwice(item)).toBe(false);
  },
);
