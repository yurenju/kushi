/**
 * Whether a tap should open the virtual keyboard. The web cannot tell whether
 * a hardware keyboard is attached, so each tap decides from its pointer type
 * and from what the editor has seen of keyboards so far. Pure: the view feeds
 * it events and measurements, and it never touches the DOM.
 */
import { unreachable } from "../../lib/result/index.ts";

/** What the editor believes about the keyboard. */
export type KeyboardGuess = {
  /** A hardware keyboard looks attached, so a finger tap edits right away. */
  readonly hardwareKeyboard: boolean;
};

export const initialKeyboardGuess: KeyboardGuess = { hardwareKeyboard: false };

/**
 * How many CSS pixels the visual viewport must lose at the bottom to count as
 * a virtual keyboard. Virtual keyboards take 250px or more; a hardware
 * keyboard's shortcut bar on iPadOS takes about 55px.
 */
export const VIRTUAL_KEYBOARD_MIN_INSET = 150;

export type KeyboardSignal =
  /** A key was pressed while nothing was being edited: certain. */
  | { readonly _tag: "KeyDownWhileViewing" }
  /** Measured about half a second after editing started: a weak signal. */
  | { readonly _tag: "EditSettled"; readonly keyboardInset: number }
  /** The visual viewport changed size, at any time. */
  | { readonly _tag: "ViewportResized"; readonly keyboardInset: number };

export const virtualKeyboardShown = (keyboardInset: number): boolean =>
  keyboardInset >= VIRTUAL_KEYBOARD_MIN_INSET;

export const observeKeyboard = (guess: KeyboardGuess, signal: KeyboardSignal): KeyboardGuess => {
  switch (signal._tag) {
    case "KeyDownWhileViewing":
      return { hardwareKeyboard: true };
    case "EditSettled":
      return { hardwareKeyboard: !virtualKeyboardShown(signal.keyboardInset) };
    case "ViewportResized":
      // A virtual keyboard came up, so the hardware one was detached.
      return virtualKeyboardShown(signal.keyboardInset) ? { hardwareKeyboard: false } : guess;
    default:
      return unreachable(signal);
  }
};

/**
 * `edit`: focus the text so typing starts at once. `place-caret`: only put the
 * caret where the tap landed, with the keyboard down; editing starts with a
 * second tap, on the caret or its Edit button.
 */
export type TapAction = "edit" | "place-caret";

/**
 * What a tap does, from the `pointerType` of its pointer events. A mouse edits
 * as on a computer; a finger or a pen (or a pointer of unknown type) waits
 * for a second tap, unless a hardware keyboard looks attached.
 */
export const tapAction = (guess: KeyboardGuess, pointerType: string): TapAction =>
  pointerType === "mouse" || guess.hardwareKeyboard ? "edit" : "place-caret";

/**
 * How much of the layout viewport's height the visual viewport leaves out,
 * in CSS pixels, not counting pinch zoom: what an on-screen keyboard covers.
 */
export const keyboardInset = (viewport: {
  readonly layoutHeight: number;
  readonly visualHeight: number;
  readonly scale: number;
}): number => Math.max(0, viewport.layoutHeight - viewport.visualHeight * viewport.scale);
