import { expect, test } from "vitest";
import { placeBeside } from "./place-beside.ts";

const CARD = { width: 320, height: 200 };
const WINDOW = { width: 1280, height: 800 };
const box = (left: number, top: number, width = 130, height = 40) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

test.each([
  ["on its right", box(300, 200), WINDOW, { left: 438, top: 200 }],
  ["on its left, with no room on the right", box(1100, 200), WINDOW, { left: 772, top: 200 }],
  ["up from the bottom of the window", box(300, 780), WINDOW, { left: 438, top: 592 }],
  ["down from its top", box(300, -20), WINDOW, { left: 438, top: 8 }],
  [
    "over part of it, with no room on either side",
    box(200, 100),
    { width: 600, height: 800 },
    { left: 272, top: 100 },
  ],
  ["under a wide one", box(280, 200, 700), WINDOW, { left: 280, top: 244 }],
  ["over a wide one, with no room under it", box(280, 700, 700), WINDOW, { left: 280, top: 496 }],
  [
    "over part of a wide one, with no room for either",
    box(280, 100, 700),
    { width: 1280, height: 260 },
    { left: 280, top: 52 },
  ],
])("a card goes %s", (_, anchor, viewport, at) => {
  expect(placeBeside(anchor, CARD, viewport)).toEqual(at);
});
