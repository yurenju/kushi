import { expect, test } from "vitest";
import { contrast } from "./contrast.ts";
import "./tokens.css";

// The six colours of a canvas (白板), and what has none of its own, are seen
// in light and in dark: a line or a frame at 3:1 against what it is on
// (WCAG 1.4.11), and a text written in them at 4.5:1 (1.4.3).

test.each(["light", "dark"])(
  "the colours of a canvas are told from what is behind them in %s",
  (theme) => {
    document.documentElement.dataset["theme"] = theme;
    const seen = ["1", "2", "3", "4", "5", "6"].map((name) => {
      const color = `var(--canvas-${name})`;
      const tint = `color-mix(in srgb, ${color} 8%, var(--paper-raised))`;
      // The name of a group, and the text of an edge, as canvas.css writes them.
      const text = `color-mix(in srgb, ${color} 70%, var(--ink))`;
      return {
        name,
        // An edge and a group's frame on the paper, a swatch on the toolbar, a card's frame on its own tint.
        line: ["var(--paper)", "var(--paper-raised)", tint].every((on) => contrast(color, on) >= 3),
        text: contrast(text, "var(--paper)") >= 4.5,
      };
    });
    delete document.documentElement.dataset["theme"];
    expect(seen.filter(({ line, text }) => !line || !text)).toEqual([]);
  },
);
