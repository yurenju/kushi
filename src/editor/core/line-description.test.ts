import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { describeLine } from "./index.ts";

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

  test("its spans cover the whole line, in order, without gaps or overlaps", () => {
    fc.assert(
      fc.property(
        fc.string({ unit: "grapheme" }).filter((s) => !/[\r\n]/.test(s)),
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
});
