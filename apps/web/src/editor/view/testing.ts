/**
 * Helpers for the editor's browser tests. Test-only: nothing in the editor
 * imports this module.
 */
import { expect, onTestFinished } from "vitest";
import { cdp, commands, server } from "vitest/browser";
import { type VaultFiles, vaultFilesOf } from "@kushi/core/core/links/index.ts";
import { treeOf } from "@kushi/core/core/links/testing.ts";
import {
  FileNotFound,
  type NotePath,
  type ReadBytesError,
  VaultAccessFailed,
} from "@kushi/core/core/vault/index.ts";
import { type AsyncResult, err, ok, panic } from "@kushi/core/lib/result/index.ts";
import { caret, type NoteContent } from "@kushi/core/editor/core/index.ts";
import { lineElementsOf } from "./dom-position.ts";
import { type EditorOptions, type EditorView, mountEditor } from "./editor.ts";
import type { LinkFiles } from "./link-suggestions.ts";
import type { EmbeddedText, NoteSource } from "./note-embeds.ts";
import { checkConsistency, formatMismatches, snapshotOf } from "./snapshot.ts";

/**
 * The design tokens the editor's layout and colours depend on. The app
 * supplies them from tokens.css; the view cannot import app styles, so tests
 * set them on the host. Values follow src/app/styles/tokens.css.
 */
const TOKENS: Readonly<Record<string, string>> = {
  "--note-size": "16px",
  "--note-body": "350 var(--note-size) / round(1.7em, 1px) sans-serif",
  "--note-h1": "700 calc(1.6 * var(--note-size)) / round(1.3em, 1px) sans-serif",
  "--note-h2": "700 calc(1.3 * var(--note-size)) / round(1.3em, 1px) sans-serif",
  "--note-level": "500 11px/15px sans-serif",
  "--paragraph-gap": "1em",
  "--h1-gap-above": "28px",
  "--h2-gap-above": "20px",
  "--h3-gap-above": "12px",
  "--heading-gap-below": "4px",
  "--indent": "1.5em",
  "--marker-gap": "0.5em",
  "--level-width": "15px",
  "--level-gap": "8px",
  "--level-chevron": "14px",
  "--task-box": "0.8em",
  "--task-check-stroke": "1.5px",
  "--bullet-size": "round(0.3em, 1px)",
  "--radius-xs": "2px",
  "--radius-sm": "3px",
  "--ui-section": "400 12px/16px sans-serif",
  "--paper": "#edebe7",
  "--space-1": "4px",
  "--space-2": "8px",
  "--space-3": "12px",
  "--space-5": "24px",
  "--ink": "#363431",
  "--ink-muted": "#757370",
  "--ink-meta": "#92908d",
  "--ink-faint": "#aaa8a5",
  "--ink-quote": "#565451",
  "--warn": "#8a5a00",
  "--danger": "#a3332a",
  "--touch-target": "44px",
  "--accent": "#44638a",
  "--link": "var(--accent)",
  "--paper-raised": "#f4f3f1",
  "--shadow-popover": "0 6px 18px rgba(43, 42, 39, 0.14)",
  "--radius-md": "6px",
  "--figure-failed-height": "3em",
  "--radius-item": "5px",
  "--radius-full": "999px",
  "--ui-body": "400 13px/20px sans-serif",
  "--ui-url": "400 12px/1.5 monospace",
  "--duration-hover-delay": "500ms",
  "--line": "#d7d5d1",
  "--line-strong": "#c5c3bf",
  "--cell-current": "rgba(68, 99, 138, 0.09)",
  "--highlight": "rgba(68, 99, 138, 0.16)",
  "--label": "#dbd9d5",
  "--label-raised": "#dbd9d5",
  "--code-bg": "#e4e2de",
  "--image-bg": "#dbd9d5",
  "--note-code": "400 calc(0.875 * var(--note-size)) / round(1.7em, 1px) monospace",
  "--note-table": "350 calc(0.9375 * var(--note-size)) / 1.6 sans-serif",
  "--duration-reveal": "120ms",
  "--duration-open": "180ms",
  "--duration-close": "140ms",
  "--ease-move": "cubic-bezier(0.2, 0, 0, 1)",
  "--selection": "rgba(68, 99, 138, 0.22)",
  "--font-sans": "sans-serif",
  "--font-mono": "monospace",
};

/**
 * What a file of the test vault reads as: its bytes, or a failure;
 * `gone` is listed but no longer there when read.
 */
export type FakeFile = Uint8Array<ArrayBuffer> | "unreadable" | "gone";

/**
 * A vault of `files` as the editor sees it for its embeds: listed for the
 * link resolver, and read through `readImage`, which counts its reads.
 */
export const fakeVault = (files: Readonly<Record<string, FakeFile>>) => {
  let current = vaultFilesOf(treeOf(Object.keys(files)));
  const contents = new Map(Object.entries(files));
  const listeners = new Set<() => void>();
  const reads: string[] = [];
  const linkFiles: LinkFiles = {
    current: () => current,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const readImage = async (
    path: NotePath,
  ): AsyncResult<Uint8Array<ArrayBuffer>, ReadBytesError> => {
    reads.push(path);
    const content = contents.get(path);
    if (content === undefined || content === "gone") return err(new FileNotFound(path));
    if (content === "unreadable") return err(new VaultAccessFailed("unreadable"));
    return ok(content);
  };
  return {
    linkFiles,
    readImage,
    reads,
    /** Adds a file, as if written outside Kushi, and lists the vault again. */
    add: (path: string, content: FakeFile) => {
      contents.set(path, content);
      current = vaultFilesOf(treeOf([...contents.keys()]));
      for (const listener of listeners) listener();
    },
  };
};

/** What `fakeNotes` holds at a path: a note's text, or what came of reading it. */
type FakeNote = string | EmbeddedText;

/**
 * Notes for a note at `notePath` to embed. As in the app, a note's text is
 * known only once it was wanted, and its reads finish when `arrive` is
 * called, or at once unless `holds`.
 */
export const fakeNotes = (
  files: Readonly<Record<string, FakeNote>>,
  { holds = false, images }: { readonly holds?: boolean; readonly images?: FakeVault } = {},
) => {
  const notes = new Map(Object.entries(files));
  const [notePath] = vaultFilesOf(treeOf(["這篇.md"])).targets.map(({ path }) => path);
  if (notePath === undefined) panic("no note");
  const listing = () => vaultFilesOf(treeOf(["這篇.md", ...notes.keys()]));
  let current: VaultFiles | undefined = listing();
  let provisional = false;
  const known = new Map<string, EmbeddedText>();
  const wanted = new Map<string, number>();
  const listeners = new Map<string, Set<() => void>>();
  const listListeners = new Set<() => void>();
  const titles = new Map<string, string>();
  const titleListeners = new Set<() => void>();
  const opened: { path: string; beside: boolean }[] = [];
  const followed: { from: string; target: string; beside: boolean }[] = [];
  const arrive = (path: string) => {
    const note = notes.get(path);
    if (note === undefined) return;
    known.set(path, typeof note === "string" ? { _tag: "Read", text: note } : note);
    for (const listener of listeners.get(path) ?? []) listener();
  };
  const linkFiles: LinkFiles = {
    current: () => current,
    onChange: (listener) => {
      listListeners.add(listener);
      return () => listListeners.delete(listener);
    },
  };
  const source: NoteSource = {
    notePath,
    files: linkFiles,
    provisional: () => provisional,
    of: (path) => known.get(path),
    subscribe: (path, listener) => {
      const all = listeners.get(path) ?? new Set();
      listeners.set(path, all.add(listener));
      return () => all.delete(listener);
    },
    titleOf: (path) => titles.get(path),
    onTitles: (listener) => {
      titleListeners.add(listener);
      return () => titleListeners.delete(listener);
    },
    want: (path) => {
      wanted.set(path, (wanted.get(path) ?? 0) + 1);
      if (!holds && !known.has(path)) queueMicrotask(() => arrive(path));
      return () => wanted.set(path, (wanted.get(path) ?? 0) - 1);
    },
    imagesOf: (path) => ({
      notePath: path,
      files: images?.linkFiles ?? linkFiles,
      read: images?.readImage ?? (async (at) => err(new FileNotFound(at))),
    }),
    open: (path, beside) => opened.push({ path, beside }),
    openLink: (from, target, beside) => followed.push({ from, target, beside }),
  };
  return {
    source,
    opened,
    followed,
    /** The notes wanted now. */
    wanted: () => [...wanted].filter(([, count]) => count > 0).map(([path]) => path),
    arrive,
    /** Changes a note, or adds it, as if typed or written elsewhere. */
    write: (path: string, note: FakeNote) => {
      const isNew = !notes.has(path);
      notes.set(path, note);
      if (isNew) {
        current = listing();
        for (const listener of listListeners) listener();
      } else arrive(path);
    },
    /** Gives the note at `path` a title, as its `title` property would; undefined takes it away. */
    call: (path: string, title: string | undefined) => {
      if (title === undefined) titles.delete(path);
      else titles.set(path, title);
      for (const listener of titleListeners) listener();
    },
    /** Whether the vault is only as last known; it is listed again, the same. */
    lastKnown: (isSo: boolean) => {
      provisional = isSo;
      current = listing();
      for (const listener of listListeners) listener();
    },
    /** Lists the vault again without `path`; given none, as before it was ever listed. */
    unlist: (path?: string) => {
      if (path !== undefined) notes.delete(path);
      current = path === undefined ? undefined : listing();
      for (const listener of listListeners) listener();
    },
  };
};

export type FakeVault = ReturnType<typeof fakeVault>;

const mounted: EditorView[] = [];

/** Mounts a focused editor for `note`, a text or one with other views, in a host that carries the design tokens. */
export const mountForTest = (
  note: string | NoteContent,
  options: EditorOptions = {},
): EditorView => {
  const host = document.createElement("div");
  for (const [name, value] of Object.entries(TOKENS)) {
    // The page may have one of its own (`showMotion`).
    if (document.documentElement.style.getPropertyValue(name) === "") {
      host.style.setProperty(name, value);
    }
  }
  document.body.append(host);
  const view = mountEditor(host, note, options);
  mounted.push(view);
  view.focus();
  return view;
};

/**
 * Destroys every editor `mountForTest` made. Call it from `afterEach`.
 * First waits until each one has handled the input given so far (see
 * `settled`), except one a test left composing, whose composition will
 * never end (the check leaves its composing lines to the browser), then checks that its screen agrees with its model (see
 * `checkConsistency`), and fails the test with the mismatches if not, once
 * every editor is gone. So a test that breaks lines it never asserts on
 * still fails. Measuring tests call no check while they measure: this one
 * runs after.
 */
export const unmountAll = async (): Promise<void> => {
  await Promise.all(mounted.filter((view) => !view.composing()).map((view) => view.settled()));
  const mismatches = mounted.flatMap((view) => checkConsistency(view));
  for (const view of mounted.splice(0)) view.destroy();
  document.body.replaceChildren();
  if (mismatches.length > 0) panic(formatMismatches(mismatches));
};

/** The elements that draw each line, in order. */
export const lineElements = (view: EditorView): HTMLElement[] => lineElementsOf(view.element);

export const lineAt = (view: EditorView, index: number): HTMLElement =>
  lineElements(view)[index] ?? panic(`no line ${index}`);

/** The text node and offset of `column` in `line`. */
export const textAt = (
  view: EditorView,
  line: number,
  column: number,
): { node: Text; offset: number } => {
  const walker = document.createTreeWalker(lineAt(view, line), NodeFilter.SHOW_TEXT);
  let remaining = column;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof Text && remaining < node.length) return { node, offset: remaining };
    remaining -= node.textContent?.length ?? 0;
  }
  return panic(`no character at ${line}:${column}`);
};

/** Where the character at `line`, `column` is drawn (its first box, if it wraps). */
export const charBox = (view: EditorView, line: number, column: number): DOMRect => {
  const { node, offset } = textAt(view, line, column);
  const range = document.createRange();
  range.setStart(node, offset);
  range.setEnd(node, offset + 1);
  return range.getClientRects()[0] ?? panic(`nothing drawn at ${line}:${column}`);
};

/** The computed style of the element the character at `line`, `column` is in. */
export const styleAt = (view: EditorView, line: number, column: number): CSSStyleDeclaration =>
  getComputedStyle(textAt(view, line, column).node.parentElement ?? panic("no parent"));

/** Puts the caret at `line`, `column` and waits until the editor has handled the move (see `settled`). */
export const placeCaret = async (view: EditorView, line: number, column: number) => {
  view.select(caret(line, column));
  await view.settled();
  expect(view.state().selection).toEqual(caret(line, column));
};

/** The columns of line `line` the caret can be at: all, but in a table drawn as one only those of its cells' text. */
export const caretColumns = (view: EditorView, line: number): number[] => {
  const { text, cells } = snapshotOf(view).lines[line] ?? panic(`no line ${line}`);
  const columns = Array.from({ length: text.length + 1 }, (_, column) => column);
  return cells === undefined
    ? columns
    : columns.filter((column) => cells.some(({ from, to }) => from <= column && column <= to));
};

/**
 * Each of `steps` (or `0` up to `steps`, given a count), stopping the test
 * with the reason `signal` was aborted for, before each step, once it is.
 * Pass the test context's `signal`, which Vitest aborts when the test times
 * out: a loop that sends dozens of inputs or more then stops at its timeout,
 * instead of going on typing into the tests after it.
 *
 * ```ts
 * test("…", async ({ signal }) => {
 *   for (const _ of whileRunning(signal, 600)) await userEvent.keyboard("{ArrowRight}");
 * });
 * ```
 */
export function whileRunning(signal: AbortSignal, steps: number): Generator<number>;
export function whileRunning<T>(signal: AbortSignal, steps: Iterable<T>): Generator<T>;
export function* whileRunning<T>(
  signal: AbortSignal,
  steps: number | Iterable<T>,
): Generator<number | T> {
  const all = typeof steps === "number" ? Array.from({ length: steps }, (_, step) => step) : steps;
  for (const step of all) {
    signal.throwIfAborted();
    yield step;
  }
}

/**
 * The timeout for a test that sends a dozen or more key presses or clicks
 * one call at a time because it checks something after each. Alone a call
 * takes a few milliseconds, but with three `pnpm check` at once (load about
 * 40 on 16 cores) one took up to 750ms, so twenty of them ran past Vitest's
 * default 15 seconds (#139). Pass it as the test's timeout and send each
 * call through `whileRunning`.
 */
export const ONE_CALL_AT_A_TIME_TIMEOUT_MS = 60_000;

/** A rectangle rounded to 1/100 px, so sub-pixel noise does not count as movement. */
export type Box = {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
};

/** Where one line is drawn: its element, and each piece of its raw text. */
export type LineLayout = { readonly line: Box; readonly text: readonly Box[] };

const round = (value: number) => Math.round(value * 100) / 100;

const boxOf = (rect: DOMRect): Box => ({
  left: round(rect.left),
  top: round(rect.top),
  width: round(rect.width),
  height: round(rect.height),
});

/** Every visual fragment of the raw text in a line element. */
const textBoxes = (lineElement: Element): Box[] => {
  const boxes: Box[] = [];
  const walker = document.createTreeWalker(lineElement, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) boxes.push(boxOf(rect));
  }
  return boxes;
};

/**
 * Measures where every line, and every piece of text in it, is drawn.
 * Measure, move the caret, measure again: if the two are equal, the layout
 * did not jump. Hidden text (for example a heading's `#` while the caret
 * is elsewhere) still has a box, so revealing it counts only if it moves
 * something.
 *
 * ```ts
 * const before = measureLayout(view.element);
 * await userEvent.keyboard("{ArrowDown}");
 * expect(measureLayout(view.element)).toEqual(before);
 * ```
 */
export const measureLayout = (root: HTMLElement): LineLayout[] =>
  lineElementsOf(root).map((lineElement) => ({
    line: boxOf(lineElement.getBoundingClientRect()),
    text: textBoxes(lineElement),
  }));

/**
 * The font families of a computed style, unquoted. Chromium quotes names with
 * spaces and Firefox does not, so compare these, not the string.
 */
export const fontFamilies = (style: CSSStyleDeclaration): string[] =>
  style.fontFamily.split(",").map((family) => family.trim().replace(/^"(.*)"$/, "$1"));

/**
 * Whether the tests run in Chromium. They run there, and in CI in Firefox
 * too. Some can run only in Chromium, because they drive it over CDP (IME
 * composition, the device pixel ratio, the fonts a node is drawn with) or
 * rely on its timing. Mark those `test.runIf(inChromium)` or
 * `describe.runIf(inChromium)`, never with a check of their own; in other
 * browsers they are reported as skipped.
 */
export const inChromium = server.browser === "chromium";

/**
 * Resolves once the web fonts the text on screen needs are loaded, and it is
 * laid out with them. One font may be asked for only once another is there,
 * so it looks again after a frame. Await it before measuring where text is.
 */
export const fontsLoaded = async (): Promise<void> => {
  do {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(resolve));
  } while (document.fonts.status === "loading");
};

/**
 * The fonts that actually draw the nodes `query` finds (a selector or text,
 * as DevTools' search takes it), over CDP, so Chromium only (`inChromium`).
 * Ask this rather than unicode-range or document.fonts.check(): a face can
 * claim code points it has no glyph for. CDP names the face, such as
 * "Noto Sans TC Thin" for a variable font's default instance, not the CSS
 * family, so compare prefixes. A font from this machine rather than the
 * bundled web fonts is marked " (system)". Await document.fonts.ready first.
 */
export const drawnFonts = async (query: string): Promise<string[]> => {
  const session = cdp();
  await session.send("DOM.enable");
  await session.send("CSS.enable");
  // Tests run in an iframe; search pierces into it, a querySelector on the
  // top document would not.
  await session.send("DOM.getDocument", { depth: -1, pierce: true });
  const { searchId, resultCount } = await session.send("DOM.performSearch", { query });
  if (resultCount === 0) panic(`nothing on the page matches ${query}`);
  const { nodeIds } = await session.send("DOM.getSearchResults", {
    searchId,
    fromIndex: 0,
    toIndex: resultCount,
  });
  const names = new Set<string>();
  for (const nodeId of nodeIds) {
    const { fonts } = await session.send("CSS.getPlatformFontsForNode", { nodeId });
    for (const { familyName, isCustomFont } of fonts) {
      names.add(isCustomFont ? familyName : `${familyName} (system)`);
    }
  }
  return [...names];
};

/** A modifier key held while a mouse button changes, as Playwright names it. */
export type MouseModifier = "Alt" | "Control" | "Meta" | "Shift";

/** A point of the window. */
type ScreenPoint = { readonly x: number; readonly y: number };

/** One mouse action; scripts/browser-commands.ts carries it out and declares the same type. */
type MouseAction = {
  readonly type: "down" | "move" | "up" | "click" | "doubleClick" | "wheel";
  readonly x: number;
  readonly y: number;
  readonly steps?: number;
  readonly dx?: number;
  readonly dy?: number;
  readonly button?: "right";
  readonly modifiers?: readonly MouseModifier[];
  readonly keepsModifiers?: boolean;
};

declare module "vitest/browser" {
  interface BrowserCommands {
    mouse: (action: MouseAction) => Promise<void>;
    lockClipboard: () => Promise<number>;
    unlockClipboard: (token: number) => Promise<void>;
    motion: (wanted: "reduce" | "no-preference") => Promise<void>;
  }
}

/**
 * Has things move for the rest of the test, which every other test has at
 * once as if the person asked for less motion (vitest.config.ts). They take a
 * minute, so that whatever the machine does they are still on their way when
 * looked at, unless `slowly` is false. Playwright's own clicks wait for what
 * they click to stand still: press with `mouse`, the keyboard or `click()`.
 * Before `mountForTest`, which takes the times as they are then.
 */
export const showMotion = async ({ slowly = true } = {}): Promise<void> => {
  await commands.motion("no-preference");
  const { style } = document.documentElement;
  if (slowly) {
    style.setProperty("--duration-open", "60s");
    style.setProperty("--duration-close", "60s");
  }
  onTestFinished(async () => {
    style.removeProperty("--duration-open");
    style.removeProperty("--duration-close");
    await commands.motion("reduce");
  });
};

/** What moves for a time, which leaves out a caret that blinks. */
const moving = () =>
  document
    .getAnimations()
    .filter(({ effect }) => Number.isFinite(effect?.getComputedTiming().endTime));

/** Has all that moves stand still `share` of its time on its way, after `showMotion`. */
export const holdMotion = (share: number): void => {
  for (const animation of moving()) {
    animation.pause();
    animation.currentTime = share * 60_000;
  }
};

/** Has all that moves be where it goes. */
export const finishMotion = (): void => {
  for (const animation of moving()) animation.finish();
};

/**
 * The real mouse, driven by Playwright, so the browser sends trusted events
 * in every browser. Points are in the test's own coordinates, the ones
 * `getBoundingClientRect` gives. Each call waits until the browser has the
 * event, not until the editor has handled it; poll for the result.
 *
 * ```ts
 * await mouse.down(from.x, from.y);
 * await mouse.move(to.x, to.y);
 * await mouse.up(to.x, to.y);
 * await mouse.click(x, y, ["Shift"]);
 * await mouse.doubleClick(x, y);
 * await mouse.drag(middleOf("甲"), middleOf("乙"), { before: () => expect(…) });
 * await mouse.wheel(x, y, 0, 120);
 * ```
 */
export const mouse = {
  /** Moves to the point and presses the left button, holding `modifiers`. */
  down: (x: number, y: number, modifiers: readonly MouseModifier[] = []) =>
    commands.mouse({ type: "down", x, y, modifiers }),
  /** Moves to the point, the button staying as it is, by `steps` points on the way there. */
  move: (x: number, y: number, steps = 1) => commands.mouse({ type: "move", x, y, steps }),
  /** Moves to the point and releases the left button, holding `modifiers`. */
  up: (x: number, y: number, modifiers: readonly MouseModifier[] = []) =>
    commands.mouse({ type: "up", x, y, modifiers }),
  /** Moves to the point and presses the right button, whether the left one is down or not. */
  downRight: (x: number, y: number) => commands.mouse({ type: "down", button: "right", x, y }),
  /** Moves to the point and releases the right button. */
  upRight: (x: number, y: number) => commands.mouse({ type: "up", button: "right", x, y }),
  /** Presses and releases the left button at the point, holding `modifiers`. */
  click: (x: number, y: number, modifiers: readonly MouseModifier[] = []) =>
    commands.mouse({ type: "click", x, y, modifiers }),
  rightClick: (x: number, y: number) => commands.mouse({ type: "click", x, y, button: "right" }),
  /**
   * Double-clicks the left button at the point. Never two `click`s: on a busy
   * machine they come too far apart to be a double click.
   */
  doubleClick: (x: number, y: number) => commands.mouse({ type: "doubleClick", x, y }),
  /**
   * Presses the left button at `from`, moves over `via` to `to`, `steps`
   * moves for each leg, and releases it there, holding `modifiers` from
   * before the press until after the release, as a person does. `before` runs
   * just before the release, the modifiers still held, to look at a drag in
   * progress or to call it off.
   * Take the points from what is on screen, never write pixels.
   */
  drag: async (
    from: ScreenPoint,
    to: ScreenPoint,
    {
      via = [],
      steps = 4,
      before,
      modifiers = [],
    }: {
      readonly via?: readonly ScreenPoint[];
      readonly steps?: number;
      readonly before?: () => unknown;
      readonly modifiers?: readonly MouseModifier[];
    } = {},
  ): Promise<void> => {
    await commands.mouse({ type: "down", x: from.x, y: from.y, modifiers, keepsModifiers: true });
    try {
      for (const { x, y } of [...via, to]) await mouse.move(x, y, steps);
      await before?.();
    } finally {
      // Whatever `before` found, no button and no key stays down for the next test.
      await mouse.up(to.x, to.y, modifiers);
    }
  },
  /** Moves to the point and turns the wheel by `dx`, `dy` pixels, holding `modifiers`. */
  wheel: (x: number, y: number, dx: number, dy: number, modifiers: readonly MouseModifier[] = []) =>
    commands.mouse({ type: "wheel", x, y, dx, dy, modifiers }),
};

/**
 * Runs `body` holding the real clipboard, so no other test file writes it in
 * between. The browser has one clipboard and test files run at once; wrap
 * the whole of a test's use of it, from the first copy or cut to the last
 * paste. Tests that only mock `navigator.clipboard` or read an event's own
 * `clipboardData` do not need it. The clipboard is released when `body`
 * settles, or when the test ends if `body` never does (a timed-out test).
 *
 * ```ts
 * await withClipboard(async () => {
 *   await userEvent.copy();
 *   await userEvent.paste();
 * });
 * ```
 */
export const withClipboard = async <T>(body: () => Promise<T>): Promise<T> => {
  const token = await commands.lockClipboard();
  let held = true;
  const release = async () => {
    if (!held) return;
    held = false;
    await commands.unlockClipboard(token);
  };
  onTestFinished(release);
  try {
    return await body();
  } finally {
    await release();
  }
};
