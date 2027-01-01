import { expect, test } from "vitest";
import { contrast } from "./contrast.ts";
import "./tokens.css";

// Text on the marks of 重複的字詞 is read at 4.5:1 (WCAG 1.4.3), and a swatch in
// the list is told from what it is on at 3:1 (1.4.11).

test.each(["light", "dark"])("words are read on the colours they are marked in, in %s", (theme) => {
  document.documentElement.dataset["theme"] = theme;
  const seen = ["1", "2", "3", "4", "5", "6"].map((name) => ({
    name,
    marked: contrast("var(--ink)", `var(--word-${name})`) >= 4.5,
    strong: contrast("var(--word-on-strong)", `var(--word-strong-${name})`) >= 4.5,
    swatch: ["var(--paper-sunk)", "var(--label)", "var(--label-raised)"].every(
      (on) => contrast(`var(--word-strong-${name})`, on) >= 3,
    ),
  }));
  delete document.documentElement.dataset["theme"];
  expect(seen.filter(({ marked, strong, swatch }) => !marked || !strong || !swatch)).toEqual([]);
});
