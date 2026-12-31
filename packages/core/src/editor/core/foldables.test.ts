import { describe, expect, test } from "vitest";
import { foldablesOf } from "./foldables.ts";
import { parseNoteText } from "./note-text.ts";

/** What can be folded in the note of `lines`: the kind of each, its line and the last one it hides. */
const ranges = (...lines: string[]) =>
  foldablesOf(parseNoteText(lines.join("\n"))).map(({ kind, from, to }) => [kind, from, to]);

describe("headings", () => {
  test("fold to the next one as high or higher, or the note's end, blank lines too", () => {
    expect(ranges("# A", "", "## B", "b", "", "### C", "c", "## D", "d", "# E", "e", "")).toEqual([
      ["heading", 0, 8],
      ["heading", 2, 6],
      ["heading", 5, 6],
      ["heading", 7, 8],
      ["heading", 9, 11],
    ]);
  });

  test("take in lists, code, tables and callouts", () => {
    expect(
      ranges("## A", "- a", "```", "# no heading", "```", "| a |", "| - |", "> [!info]- c", "> d"),
    ).toEqual([
      ["heading", 0, 8],
      ["callout", 7, 8],
    ]);
  });

  test("with nothing under them but blank lines cannot fold", () => {
    expect(ranges("# A", "", "# B", "## C", "", "")).toEqual([["heading", 2, 5]]);
  });

  test("in the frontmatter and in quotes are none", () => {
    expect(ranges("---", "# a", "b: c", "---", "> # A", "> text")).toEqual([]);
  });
});

describe("list items", () => {
  test("fold the deeper ones right under them, whatever kind each is", () => {
    expect(
      ranges("- a", "  1. b", "    - [ ] c", "  2. d", "- [x] e", "  - f", "- g", "text"),
    ).toEqual([
      ["item", 0, 3],
      ["item", 1, 2],
      ["item", 4, 5],
    ]);
  });

  test("take in blank lines only between what they fold", () => {
    expect(ranges("- a", "", "  - b", "", "", "- c", "", "text")).toEqual([["item", 0, 2]]);
    expect(ranges("- a", "  - b", "", "  - c", "", "text", "  - d")).toEqual([["item", 0, 3]]);
  });

  test("take in their own further lines, which alone are nothing to fold", () => {
    expect(ranges("- a", "  more", "  - b", "    more", "- c", "  more")).toEqual([["item", 0, 3]]);
  });

  test("end where the text of an item further out goes on", () => {
    expect(ranges("- a", "  - b", "    - c", "  more of a", "  - d")).toEqual([
      ["item", 0, 4],
      ["item", 1, 2],
    ]);
  });

  test("follow the note's indent", () => {
    expect(ranges("- a", "    - b", "        - c", "    - d")).toEqual([
      ["item", 0, 3],
      ["item", 1, 2],
    ]);
  });

  test("in quotes are none, and a divider ends a list", () => {
    expect(ranges("> - a", ">   - b")).toEqual([]);
    expect(ranges("- a", "- - -", "  - b")).toEqual([]);
  });
});
