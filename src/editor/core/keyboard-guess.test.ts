import { describe, expect, test } from "vitest";
import {
  initialKeyboardGuess,
  type KeyboardGuess,
  keyboardInset,
  observeKeyboard,
  tapAction,
  VIRTUAL_KEYBOARD_MIN_INSET,
  virtualKeyboardShown,
} from "./keyboard-guess.ts";

const withKeyboard: KeyboardGuess = { hardwareKeyboard: true };
const shown = VIRTUAL_KEYBOARD_MIN_INSET;
const notShown = VIRTUAL_KEYBOARD_MIN_INSET - 1;

describe("tapAction", () => {
  test("a mouse click edits right away, as on a computer", () => {
    expect(tapAction(initialKeyboardGuess, "mouse")).toBe("edit");
    expect(tapAction(withKeyboard, "mouse")).toBe("edit");
  });

  test("a finger or pen only places the caret when no hardware keyboard was seen", () => {
    expect(tapAction(initialKeyboardGuess, "touch")).toBe("place-caret");
    expect(tapAction(initialKeyboardGuess, "pen")).toBe("place-caret");
  });

  test("a finger or pen edits right away once a hardware keyboard was seen", () => {
    expect(tapAction(withKeyboard, "touch")).toBe("edit");
    expect(tapAction(withKeyboard, "pen")).toBe("edit");
  });

  test("an unknown pointer type follows the touch rules", () => {
    expect(tapAction(initialKeyboardGuess, "")).toBe("place-caret");
    expect(tapAction(withKeyboard, "")).toBe("edit");
  });
});

describe("observeKeyboard", () => {
  test("starts without a hardware keyboard", () => {
    expect(initialKeyboardGuess).toEqual({ hardwareKeyboard: false });
  });

  test("a key press while nothing is being edited means a hardware keyboard", () => {
    expect(observeKeyboard(initialKeyboardGuess, { _tag: "KeyDownWhileViewing" })).toEqual(
      withKeyboard,
    );
    expect(observeKeyboard(withKeyboard, { _tag: "KeyDownWhileViewing" })).toEqual(withKeyboard);
  });

  test("editing started and no virtual keyboard came up: a hardware keyboard", () => {
    expect(
      observeKeyboard(initialKeyboardGuess, { _tag: "EditSettled", keyboardInset: notShown }),
    ).toEqual(withKeyboard);
    expect(
      observeKeyboard(initialKeyboardGuess, { _tag: "EditSettled", keyboardInset: 0 }),
    ).toEqual(withKeyboard);
  });

  test("editing started and a virtual keyboard came up: no hardware keyboard", () => {
    expect(observeKeyboard(withKeyboard, { _tag: "EditSettled", keyboardInset: shown })).toEqual(
      initialKeyboardGuess,
    );
    expect(
      observeKeyboard(initialKeyboardGuess, { _tag: "EditSettled", keyboardInset: shown }),
    ).toEqual(initialKeyboardGuess);
  });

  test("the viewport shrinking for a virtual keyboard forgets the hardware keyboard", () => {
    expect(
      observeKeyboard(withKeyboard, { _tag: "ViewportResized", keyboardInset: shown }),
    ).toEqual(initialKeyboardGuess);
  });

  test("other viewport changes leave the guess as it was", () => {
    expect(
      observeKeyboard(withKeyboard, { _tag: "ViewportResized", keyboardInset: notShown }),
    ).toEqual(withKeyboard);
    expect(
      observeKeyboard(initialKeyboardGuess, { _tag: "ViewportResized", keyboardInset: 0 }),
    ).toEqual(initialKeyboardGuess);
  });

  test("a hardware keyboard's shortcut bar is not a virtual keyboard", () => {
    // iPadOS shows a bar of about 55px above the bottom with a hardware keyboard attached.
    expect(virtualKeyboardShown(55)).toBe(false);
    expect(virtualKeyboardShown(notShown)).toBe(false);
    expect(virtualKeyboardShown(shown)).toBe(true);
  });
});

describe("keyboardInset", () => {
  test("is how much of the layout viewport the visual viewport leaves uncovered", () => {
    expect(keyboardInset({ layoutHeight: 800, visualHeight: 500, scale: 1 })).toBe(300);
    expect(keyboardInset({ layoutHeight: 800, visualHeight: 800, scale: 1 })).toBe(0);
  });

  test("pinch zoom alone is not a keyboard", () => {
    expect(keyboardInset({ layoutHeight: 800, visualHeight: 400, scale: 2 })).toBe(0);
    expect(keyboardInset({ layoutHeight: 800, visualHeight: 250, scale: 2 })).toBe(300);
  });

  test("is never negative", () => {
    expect(keyboardInset({ layoutHeight: 800, visualHeight: 801, scale: 1 })).toBe(0);
  });
});
