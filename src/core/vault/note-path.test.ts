import { describe, expect, test } from "vitest";
import { isNote, nameOf, parseNotePath } from "./index.ts";

describe("a note path from outside", () => {
  test.each(["日記/2026-12-10.md", "README.md", "a/b/c.canvas", "有 空白.md"])(
    "%s is a path in the vault",
    (raw) => {
      expect(parseNotePath(raw)).toEqual({ _tag: "Ok", value: raw });
    },
  );

  test.each(["", "/abs.md", "trailing/", "a//b.md", "./a.md", "a/../b.md", "..", "a\\b.md"])(
    "%j is not",
    (raw) => {
      expect(parseNotePath(raw)._tag).toBe("Err");
    },
  );
});

test("a path's name is its last segment", () => {
  const path = parseNotePath("日記/2026/12-10.md");
  expect(path._tag === "Ok" && nameOf(path.value)).toBe("12-10.md");
});

test("only Markdown files are notes", () => {
  expect(isNote("日記/a.md")).toBe(true);
  expect(isNote("cover.png")).toBe(false);
  expect(isNote("board.canvas")).toBe(false);
  expect(isNote("notes.md.pdf")).toBe(false);
});
