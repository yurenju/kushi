// Custom commands for the browser tests (vitest.config.ts registers them).
// They run in Node, on Playwright's side, where `page` is reachable, so they
// work the same in every browser Playwright drives, unlike CDP. The tests
// call them through the helpers in apps/web/src/editor/view/testing.ts.
import type { BrowserCommand } from "vitest/node";
import { createLock } from "./lock.ts";

/** A modifier key held while a mouse button changes, as Playwright names it. */
export type MouseModifier = "Alt" | "Control" | "Meta" | "Shift";

/**
 * One mouse action at a point in the test frame's coordinates, the ones
 * `getBoundingClientRect` gives inside the test. apps/web/src/editor/view/testing.ts
 * declares the same type for the tests' side (a DOM file cannot import this
 * one); change both together.
 */
export type MouseAction = {
  readonly type: "down" | "move" | "up" | "click" | "doubleClick" | "wheel";
  readonly x: number;
  readonly y: number;
  /** In how many steps to get there, for `move` and `up`; one when left out. */
  readonly steps?: number;
  /** How far the wheel turns, in pixels, for `wheel`. */
  readonly dx?: number;
  readonly dy?: number;
  /** The button pressed or released; the left one when left out. */
  readonly button?: "right";
  readonly modifiers?: readonly MouseModifier[];
  /** Whether `modifiers` stay down after the action, until one that has them releases them. */
  readonly keepsModifiers?: boolean;
};

/**
 * Moves the mouse to the point, then presses, releases, clicks or
 * double-clicks a button, or turns the wheel, if asked, holding `modifiers`
 * for that action, and after it with `keepsModifiers`. The test page sits in
 * an iframe, so the point is shifted by the iframe's place in the page.
 */
const mouse: BrowserCommand<[action: MouseAction]> = async (context, action) => {
  const frame = await context.iframe.owner().boundingBox();
  if (frame === null) throw new Error("the test iframe is not rendered");
  const { keyboard, mouse: pointer } = context.page;
  const modifiers = action.modifiers ?? [];
  for (const key of modifiers) await keyboard.down(key);
  await pointer.move(frame.x + action.x, frame.y + action.y, { steps: action.steps ?? 1 });
  const button = { button: action.button ?? "left" } as const;
  if (action.type === "down" || action.type === "click") await pointer.down(button);
  if (action.type === "up" || action.type === "click") await pointer.up(button);
  // Sent together, without waiting for the page in between: what makes two
  // clicks a double click is the time between them, which must not be how
  // long a busy page takes to answer the first.
  if (action.type === "doubleClick") {
    await pointer.dblclick(frame.x + action.x, frame.y + action.y, button);
  }
  if (action.type === "wheel") await pointer.wheel(action.dx ?? 0, action.dy ?? 0);
  if (action.keepsModifiers === true) return;
  for (const key of modifiers.toReversed()) await keyboard.up(key);
};

/**
 * The real clipboard is one for the whole browser, and test files run at
 * once, so a test that writes it and reads it back takes this lock for the
 * whole of it. Every test file talks to this one Node process, which is why
 * the lock lives here. Tests take it through `withClipboard` in
 * apps/web/src/editor/view/testing.ts.
 */
const clipboard = createLock();

/** Waits until no other test holds the clipboard, takes it, and gives back the token to release it. */
const lockClipboard: BrowserCommand = () => clipboard.acquire();

/** Releases the clipboard taken with `token`. */
const unlockClipboard: BrowserCommand<[token: number]> = (_context, token) => {
  clipboard.release(token);
};

/**
 * Whether the browser says the person asked for less motion
 * (`prefers-reduced-motion`): tests start with it asked for (vitest.config.ts),
 * and those of an animation have it back through `showMotion` in
 * apps/web/src/editor/view/testing.ts.
 */
const motion: BrowserCommand<[wanted: "reduce" | "no-preference"]> = ({ page }, wanted) =>
  page.emulateMedia({ reducedMotion: wanted });

export const browserCommands = { mouse, lockClipboard, unlockClipboard, motion };
