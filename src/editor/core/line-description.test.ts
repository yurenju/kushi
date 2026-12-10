import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { describeDocument, describeLine, parseDocument } from "./index.ts";

/** Text of one line, rich in the characters Markdown cares about. */
const lineText = fc
  .array(
    fc.oneof(
      fc.string({ unit: "grapheme", maxLength: 4 }),
      fc.constantFrom("#", "##", "###", " ", "  ", "\t", "*", "**", "`", "中文", "👩‍👩‍👧"),
    ),
    { maxLength: 8 },
  )
  .map((pieces) => pieces.join("").replaceAll(/[\r\n]/g, ""));

describe("describing a line for rendering", () => {
  test("an empty or whitespace-only line is blank: the break between paragraphs", () => {
    expect(describeLine("").kind).toBe("blank");
    expect(describeLine("  \t").kind).toBe("blank");
  });

  test("a line with text is body text, even when it is Markdown not rendered yet", () => {
    for (const text of ["一行字", "- 清單", "[連結](https://example.com)", "[[筆記]]", " x "]) {
      expect(describeLine(text).kind).toBe("body");
    }
  });

  test("a line starting with one to six # and a space is a heading of that level", () => {
    expect(describeLine("# 標題")).toEqual({
      kind: "heading",
      level: 1,
      spans: [
        { from: 0, to: 2, role: "heading-mark" },
        { from: 2, to: 4, role: "text" },
      ],
    });
    for (const level of [1, 2, 3, 4, 5, 6]) {
      const text = `${"#".repeat(level)} Title`;
      expect(describeLine(text)).toMatchObject({ kind: "heading", level });
    }
  });

  test("# without a space after it is plain text, as in CommonMark", () => {
    expect(describeLine("#標題")).toEqual({ kind: "body", spans: [{ from: 0, to: 3, role: "text" }] });
    expect(describeLine("####### seven").kind).toBe("body");
    expect(describeLine("#hashtag and # later").kind).toBe("body");
  });

  test("a heading may be empty, indented up to three spaces, or separated by a tab", () => {
    expect(describeLine("##")).toEqual({
      kind: "heading",
      level: 2,
      spans: [{ from: 0, to: 2, role: "heading-mark" }],
    });
    expect(describeLine("   ### 三")).toEqual({
      kind: "heading",
      level: 3,
      spans: [
        { from: 0, to: 7, role: "heading-mark" },
        { from: 7, to: 8, role: "text" },
      ],
    });
    expect(describeLine("#\tTab")).toMatchObject({ kind: "heading", level: 1 });
    expect(describeLine("    # code").kind).toBe("body");
  });

  test("its spans cover the whole line, in order, without gaps or overlaps", () => {
    fc.assert(
      fc.property(
        lineText,
        (text) => {
          let next = 0;
          for (const span of describeLine(text).spans) {
            expect(span.from).toBe(next);
            expect(span.to).toBeGreaterThan(span.from);
            next = span.to;
          }
          expect(next).toBe(text.length);
        },
      ),
    );
  });

  test("a line's description depends only on that line: changing other lines leaves it alone", () => {
    fc.assert(
      fc.property(
        fc.array(lineText, { minLength: 1, maxLength: 6 }),
        fc.array(lineText, { minLength: 1, maxLength: 6 }),
        fc.nat(),
        (lines, others, pick) => {
          const index = pick % lines.length;
          const line = lines[index] ?? "";
          const changed = Array.from({ length: Math.max(others.length, index + 1) }, (_, i) =>
            i === index ? line : (others[i] ?? ""),
          );
          const before = describeDocument(parseDocument(lines.join("\n")));
          const after = describeDocument(parseDocument(changed.join("\n")));
          expect(after[index]).toEqual(before[index]);
        },
      ),
    );
  });
});
