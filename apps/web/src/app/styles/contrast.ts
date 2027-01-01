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

/** The contrast of two colours as WCAG has it, from 1 to 21. Only for tests. */
export const contrast = (a: string, b: string): number => {
  const [dark = 0, light = 0] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};
