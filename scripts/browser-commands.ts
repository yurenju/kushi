// Custom commands for the browser tests (vite.config.ts registers them).
// They run in Node, on Playwright's side, where `page` is reachable, so they
// work the same in every browser Playwright drives, unlike CDP. The tests
// call them through the helpers in src/editor/view/testing.ts.
import type { BrowserCommand } from "vitest/node";

/** A modifier key held while a mouse button changes, as Playwright names it. */
export type MouseModifier = "Alt" | "Control" | "Meta" | "Shift";

/**
 * One mouse action at a point in the test frame's coordinates, the ones
 * `getBoundingClientRect` gives inside the test. src/editor/view/testing.ts
 * declares the same type for the tests' side (a DOM file cannot import this
 * one); change both together.
 */
export type MouseAction = {
  readonly type: "down" | "move" | "up" | "click";
  readonly x: number;
  readonly y: number;
  readonly modifiers?: readonly MouseModifier[];
};

/**
 * Moves the mouse to the point, then presses, releases, or clicks the left
 * button if asked, holding `modifiers` for that action only. The test page sits in an
 * iframe, so the point is shifted by the iframe's place in the page.
 */
const mouse: BrowserCommand<[action: MouseAction]> = async (context, action) => {
  const frame = await context.iframe.owner().boundingBox();
  if (frame === null) throw new Error("the test iframe is not rendered");
  const { keyboard, mouse: pointer } = context.page;
  const modifiers = action.modifiers ?? [];
  for (const key of modifiers) await keyboard.down(key);
  await pointer.move(frame.x + action.x, frame.y + action.y);
  if (action.type === "down" || action.type === "click") await pointer.down();
  if (action.type === "up" || action.type === "click") await pointer.up();
  for (const key of modifiers.toReversed()) await keyboard.up(key);
};

export const browserCommands = { mouse };
