import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import { caret } from "../core/index.ts";
import { type EditorView, mountEditor, type Viewport } from "./index.ts";

/**
 * A visual viewport the test controls: how much an on-screen keyboard covers
 * at the bottom of the window, and resize events when that changes.
 */
const fakeViewport = () => {
  let inset = 0;
  const listeners = new Set<() => void>();
  const viewport: Viewport = {
    keyboardInset: () => inset,
    visibleArea: () => ({ top: 0, bottom: window.innerHeight - inset }),
    onResize: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  /** The keyboard came up (or went down) and now covers `pixels` at the bottom. */
  const setKeyboard = (pixels: number) => {
    inset = pixels;
    for (const listener of listeners) listener();
  };
  return { viewport, setKeyboard };
};

const VIRTUAL_KEYBOARD = 300;

const views: EditorView[] = [];

/** Mounts an editor that nobody focused, as the app does, below `before` px of page. */
const mount = (text: string, viewport: Viewport, before = 0): EditorView => {
  const host = document.createElement("div");
  host.style.setProperty("--note-body", "300 17px/1.8 sans-serif");
  host.style.setProperty("--paragraph-gap", "0.9em");
  host.style.setProperty("--touch-target", "44px");
  host.style.marginBlockStart = `${before}px`;
  // Room to scroll below the note, as a long note would have.
  host.style.paddingBlockEnd = "2000px";
  document.body.append(host);
  const view = mountEditor(host, text, { viewport });
  views.push(view);
  return view;
};

afterEach(() => {
  for (const view of views.splice(0)) view.destroy();
  document.body.replaceChildren();
  window.scrollTo(0, 0);
});

const lineAt = (view: EditorView, index: number): Element =>
  view.element.children[index] ?? panic(`no line ${index}`);

/** Where `column` of line `line` is drawn, in this frame's client coordinates. */
const pointAt = (view: EditorView, line: number, column: number) => {
  // The first text node, which a test may have wrapped in a link.
  const text =
    document.createTreeWalker(lineAt(view, line), NodeFilter.SHOW_TEXT).nextNode() ??
    panic("no text");
  const range = document.createRange();
  range.setStart(text, column);
  const rect = range.getBoundingClientRect();
  return { x: rect.left, y: rect.top + rect.height / 2 };
};

/** A point in this frame as the top-level page has it, for CDP input. */
const onPage = (point: { x: number; y: number }) => {
  const frame = window.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 };
  return { x: frame.left + point.x, y: frame.top + point.y };
};

/** A finger tap: touch pointer events, then a click, as a phone sends them. */
/** When the latest tap ended, so the next one is not read as the second half of a double tap. */
let lastTap = -Infinity;
const DOUBLE_TAP_MS = 500;

const tap = async (point: { x: number; y: number }) => {
  const wait = lastTap + DOUBLE_TAP_MS - performance.now();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  const { x, y } = onPage(point);
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  lastTap = performance.now();
};

/** A mouse click, pressed and released at one point. */
const click = async (point: { x: number; y: number }) => {
  const { x, y } = onPage(point);
  for (const type of ["mousePressed", "mouseReleased"] as const) {
    await cdp().send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
  }
};

/**
 * A tap a quarter of the way into the character after `column`: that
 * character's left edge is nearest, so the caret lands at `column` whatever
 * the font. A tap right on the edge could go either way.
 */
const tapText = (view: EditorView, line: number, column: number) => {
  const left = pointAt(view, line, column);
  const right = pointAt(view, line, column + 1);
  return tap({ x: left.x + (right.x - left.x) / 4, y: left.y });
};

/** A key pressed on a hardware keyboard while nothing that takes text is focused. */
const pressKeyWhileViewing = async () => {
  // Keys go to the focused frame, and the tests run in one: focus something
  // in it that does not take text, as a toolbar button would.
  const button = document.createElement("button");
  document.body.prepend(button);
  button.focus({ preventScroll: true });
  // Shift: a key with no default action, so the page does not scroll under the next tap.
  await userEvent.keyboard("{Shift}");
  button.blur();
  button.remove();
};

const center = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
};

const drawnCaret = () =>
  document.querySelector<HTMLElement>(".kushi-caret") ?? panic("no caret drawn");

const editButton = () => document.querySelector<HTMLElement>(".kushi-edit-button");

const shownEditButton = () => {
  const button = editButton();
  return button === null || button.hidden ? undefined : button;
};

const isEditing = (view: EditorView) =>
  document.activeElement === view.element && view.element.isContentEditable;

/** Places the caret with a tap and waits for the Edit button. */
const placeByTap = async (view: EditorView, line: number, column: number) => {
  await tapText(view, line, column);
  await expect.poll(() => view.state().selection).toEqual(caret(line, column));
  await expect.poll(shownEditButton).toBeDefined();
};

const startEditingByTap = async (view: EditorView, line: number, column: number) => {
  await placeByTap(view, line, column);
  await tap(center(shownEditButton() ?? panic("no Edit button")));
  await expect.poll(() => isEditing(view)).toBe(true);
};

describe("a finger tap while viewing", () => {
  test("only places the caret: nothing editable is focused and nothing scrolls", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字\n第二行文字", viewport, 200);
    window.scrollTo(0, 100);
    await placeByTap(view, 1, 2);

    expect(document.activeElement).not.toBe(view.element);
    expect(view.element.isContentEditable).toBe(false);
    expect(window.scrollY).toBe(100);
    const at = pointAt(view, 1, 2);
    expect(drawnCaret().hidden).toBe(false);
    expect(drawnCaret().getBoundingClientRect().left).toBeCloseTo(at.x, 0);
  });

  test("shows an Edit button below the caret, at least 44px square, with a label", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字\n第二行文字", viewport);
    await placeByTap(view, 0, 2);

    const button = shownEditButton() ?? panic("no Edit button");
    expect(button.getAttribute("aria-label")).toBe("編輯");
    expect(button.textContent).toContain("編輯");
    const box = button.getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.top).toBeGreaterThanOrEqual(drawnCaret().getBoundingClientRect().bottom - 1);
  });

  test("tapping elsewhere moves the caret, and the Edit button with it", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字\n第二行文字", viewport);
    await placeByTap(view, 0, 1);
    const before = (shownEditButton() ?? panic("no Edit button")).getBoundingClientRect();

    await placeByTap(view, 1, 4);
    const after = (shownEditButton() ?? panic("no Edit button")).getBoundingClientRect();
    expect(after.top).toBeGreaterThan(before.top);
    expect(after.left).toBeGreaterThan(before.left);
    expect(isEditing(view)).toBe(false);
  });

  test("a tap on a link opens it and places no caret", async () => {
    const { viewport } = fakeViewport();
    const view = mount("看這個連結", viewport);
    // The editor does not draw links yet; wrap raw text the way it will.
    const text = lineAt(view, 0).firstChild ?? panic("no text");
    const link = document.createElement("a");
    link.href = "#kushi-touch-link";
    text.replaceWith(link);
    link.append(text);
    const opened: string[] = [];
    link.addEventListener("click", (event) => {
      opened.push(link.hash);
      // Keep the test page where it is; the browser would follow the link here.
      event.preventDefault();
    });

    await tapText(view, 0, 1);
    await expect.poll(() => opened).toEqual(["#kushi-touch-link"]);
    expect(shownEditButton()).toBeUndefined();
    expect(isEditing(view)).toBe(false);
  });

  test("the text is not editable, so a long-press selection brings up no keyboard", async () => {
    const { viewport } = fakeViewport();
    const view = mount("可以選取的文字", viewport);
    const text = lineAt(view, 0).firstChild ?? panic("no text");
    document.getSelection()?.setBaseAndExtent(text, 1, text, 4);

    expect(view.element.isContentEditable).toBe(false);
    expect(document.activeElement).not.toBe(view.element);
    expect(document.getSelection()?.toString()).toBe("以選取");
  });

  test("a tap elsewhere after a long-press selection clears it and places the caret", async () => {
    const { viewport } = fakeViewport();
    const view = mount("可以選取的文字\n第二行文字", viewport);
    const text = lineAt(view, 0).firstChild ?? panic("no text");
    document.getSelection()?.setBaseAndExtent(text, 1, text, 4);

    await placeByTap(view, 1, 2);
    expect(document.getSelection()?.toString()).toBe("");
    expect(drawnCaret().hidden).toBe(false);
  });

  test("cutting a long-press selection copies it but leaves the text alone", async () => {
    const { viewport } = fakeViewport();
    const view = mount("可以選取的文字", viewport);
    const text = lineAt(view, 0).firstChild ?? panic("no text");
    document.getSelection()?.setBaseAndExtent(text, 1, text, 4);
    const clipboardData = new DataTransfer();
    text.dispatchEvent(
      new ClipboardEvent("cut", { clipboardData, bubbles: true, cancelable: true }),
    );

    expect(clipboardData.getData("text/plain")).toBe("以選取");
    expect(view.text()).toBe("可以選取的文字");
  });

  test("the placed caret and its Edit button follow the text when the window resizes", async () => {
    const { viewport, setKeyboard } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await placeByTap(view, 0, 2);

    // The text column moves, as it does when a phone is turned.
    view.element.style.paddingInlineStart = "60px";
    setKeyboard(0);
    expect(drawnCaret().getBoundingClientRect().left).toBeCloseTo(pointAt(view, 0, 2).x, 0);
  });
});

describe("starting to edit after placing the caret", () => {
  test("tapping Edit focuses the text with the caret where it was placed", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字\n第二行文字", viewport);
    await startEditingByTap(view, 1, 3);

    expect(view.state().selection).toEqual(caret(1, 3));
    expect(shownEditButton()).toBeUndefined();
    await userEvent.keyboard("X");
    expect(view.text()).toBe("第一行文字\n第二行X文字");
  });

  test("tapping the caret itself starts editing too", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await placeByTap(view, 0, 2);
    await tap(center(drawnCaret()));
    await expect.poll(() => isEditing(view)).toBe(true);
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("the caret's line is scrolled above the keyboard once it comes up", async () => {
    const { viewport, setKeyboard } = fakeViewport();
    const view = mount("第一行文字", viewport, window.innerHeight - 120);
    await startEditingByTap(view, 0, 2);

    setKeyboard(VIRTUAL_KEYBOARD);
    await expect
      .poll(() => drawnCaret().getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(window.innerHeight - VIRTUAL_KEYBOARD);
    expect(drawnCaret().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
  });
});

describe("going back to viewing", () => {
  test("leaving the text keeps the caret and the Edit button where they were", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字\n第二行文字", viewport);
    await startEditingByTap(view, 1, 3);
    const caretBefore = drawnCaret().getBoundingClientRect();

    view.element.blur();
    await expect.poll(shownEditButton).toBeDefined();
    expect(view.element.isContentEditable).toBe(false);
    expect(drawnCaret().hidden).toBe(false);
    expect(drawnCaret().getBoundingClientRect().left).toBeCloseTo(caretBefore.left, 0);
    expect(drawnCaret().getBoundingClientRect().top).toBeCloseTo(caretBefore.top, 0);
    expect(view.state().selection).toEqual(caret(1, 3));
  });

  test("putting the virtual keyboard away goes back to viewing", async () => {
    const { viewport, setKeyboard } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await startEditingByTap(view, 0, 2);
    setKeyboard(VIRTUAL_KEYBOARD);
    setKeyboard(0);

    await expect.poll(() => isEditing(view)).toBe(false);
    expect(view.element.isContentEditable).toBe(false);
    expect(shownEditButton()).toBeDefined();
  });
});

describe("telling whether a hardware keyboard is attached", () => {
  test("a mouse click edits right away, as on a computer", async () => {
    const { viewport } = fakeViewport();
    const view = mount("first line\nsecond line", viewport);
    await click(pointAt(view, 1, 0));
    await expect.poll(() => isEditing(view)).toBe(true);
    await expect.poll(() => view.state().selection).toEqual(caret(1, 0));
    expect(shownEditButton()).toBeUndefined();
    await userEvent.keyboard("Z");
    expect(view.text()).toBe("first line\nZsecond line");
  });

  test("after a key press while viewing, a finger tap edits right away", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await pressKeyWhileViewing();
    await tapText(view, 0, 2);

    await expect.poll(() => isEditing(view)).toBe(true);
    expect(view.state().selection).toEqual(caret(0, 2));
    expect(shownEditButton()).toBeUndefined();
  });

  test("no virtual keyboard after editing starts: later taps edit right away", async () => {
    const { viewport } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await startEditingByTap(view, 0, 1);
    // The keyboard never comes up; give the editor time to notice.
    await new Promise((resolve) => setTimeout(resolve, 700));
    view.element.blur();
    await expect.poll(() => isEditing(view)).toBe(false);
    expect(shownEditButton()).toBeUndefined();

    await tapText(view, 0, 3);
    await expect.poll(() => isEditing(view)).toBe(true);
    expect(view.state().selection).toEqual(caret(0, 3));
  });

  test("a virtual keyboard coming up forgets the hardware keyboard", async () => {
    const { viewport, setKeyboard } = fakeViewport();
    const view = mount("第一行文字", viewport);
    await pressKeyWhileViewing();
    await tapText(view, 0, 2);
    await expect.poll(() => isEditing(view)).toBe(true);
    setKeyboard(VIRTUAL_KEYBOARD);
    setKeyboard(0);
    await expect.poll(() => isEditing(view)).toBe(false);

    await placeByTap(view, 0, 4);
    expect(isEditing(view)).toBe(false);
  });
});
