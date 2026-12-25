import { expect, test } from "vitest";
import "./tokens.css";

// The six colours of a canvas (白板), and what has none of its own, are seen
// in light and in dark: a line or a frame at 3:1 against what it is on
// (WCAG 1.4.11), and a text written in them at 4.5:1 (1.4.3).

/** `value` as the browser computes it, as red, green and blue from 0 to 1. */
const rgbOf = (value: string): readonly number[] => {
  const probe = document.createElement("div");
  probe.style.color = value;
  document.body.append(probe);
  // Painted, as a colour that is mixed is computed in another notation.
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (context === null) return [];
  context.fillStyle = getComputedStyle(probe).color;
  context.fillRect(0, 0, 1, 1);
  probe.remove();
  return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3).map((each) => each / 255);
};

const luminance = (value: string): number => {
  const [r = 0, g = 0, b = 0] = rgbOf(value).map((each) =>
    each <= 0.04045 ? each / 12.92 : ((each + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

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
