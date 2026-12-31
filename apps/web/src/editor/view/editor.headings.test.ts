import { afterEach, describe, expect, test } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { caret, type Selection } from "@kushi/core/editor/core/index.ts";
import type { EditorView } from "./index.ts";
import {
  lineAt,
  measureLayout,
  mountForTest as mount,
  mouse,
  placeCaret,
  inChromium,
  unmountAll,
  ONE_CALL_AT_A_TIME_TIMEOUT_MS,
  whileRunning,
  withClipboard,
} from "./testing.ts";
import { snapshotOf } from "./snapshot.ts";

afterEach(unmountAll);

const selectRange = async (view: EditorView, selection: Selection) => {
  view.select(selection);
  await view.settled();
  expect(view.state().selection).toEqual(selection);
};

/** The element holding a heading's raw `#`s. */
const markOf = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).querySelector<HTMLElement>(".kushi-heading-mark") ??
  panic(`line ${line} has no heading mark`);

/** Where the first character of `line` after `column` is drawn. */
const charLeft = (view: EditorView, line: number, column: number): number => {
  const texts = Array.from(lineAt(view, line).childNodes).flatMap((node) =>
    node instanceof Text ? [node] : Array.from(node.childNodes).filter((n) => n instanceof Text),
  );
  let remaining = column;
  for (const text of texts) {
    if (remaining < text.length) {
      const range = document.createRange();
      range.setStart(text, remaining);
      range.setEnd(text, remaining + 1);
      return range.getBoundingClientRect().left;
    }
    remaining -= text.length;
  }
  return panic(`no character at ${line}:${column}`);
};

/** The box of the character at `column` in a heading `line` with plain text. */
const charRect = (view: EditorView, line: number, column: number): DOMRect => {
  const text =
    Array.from(lineAt(view, line).childNodes).findLast((node) => node instanceof Text) ??
    panic(`line ${line} has no heading text`);
  const textStart = (lineAt(view, line).textContent ?? "").length - text.length;
  const range = document.createRange();
  range.setStart(text, column - textStart);
  range.setEnd(text, column - textStart + 1);
  return range.getBoundingClientRect();
};

/**
 * The top of the character at `column` in a heading `line` with plain text,
 * rounded to a pixel: the row it is drawn on.
 */
const charTop = (view: EditorView, line: number, column: number): number =>
  Math.round(charRect(view, line, column).top);

/** How tall one row of `line`'s text is. */
const rowHeight = (view: EditorView, line: number): number =>
  Number.parseFloat(getComputedStyle(lineAt(view, line)).lineHeight);

/**
 * Where the first row of `line`'s plain text starts and its last one ends:
 * glyphs are centred in their row, within a pixel, as the glyph box is not
 * quite the font's ascent and descent.
 */
const rowsOf = (view: EditorView, line: number): { top: number; bottom: number } => {
  const text =
    Array.from(lineAt(view, line).childNodes).findLast((node) => node instanceof Text) ??
    panic(`line ${line} has no text`);
  const length = lineAt(view, line).textContent?.length ?? 0;
  const first = charRect(view, line, length - text.length);
  const last = charRect(view, line, length - 1);
  const leading = (rowHeight(view, line) - first.height) / 2;
  return { top: first.top - leading, bottom: last.bottom + leading };
};

/** Whether a heading shows its raw `#`s. */
const showsSource = (view: EditorView, line: number): boolean =>
  getComputedStyle(markOf(view, line)).visibility === "visible";

/** The level drawn left of a heading (`H2`), or "" while it shows none. */
const levelOf = (view: EditorView, line: number): string => {
  const { display, content } = getComputedStyle(markOf(view, line), "::before");
  return display === "none" ? "" : (/H\d/.exec(content)?.[0] ?? "");
};

describe("headings", () => {
  test("H1 is 1.6 times the body size, H2 1.3 times, and every level is weight 700", () => {
    const view = mount("# 一\n## 二\n### 三\n###### 六\n正文");
    const style = (line: number) => getComputedStyle(lineAt(view, line));
    expect(snapshotOf(view).lines[0]?.kind).toEqual({ kind: "heading", level: 1 });
    expect(style(0).fontSize).toBe("25.6px");
    expect(style(1).fontSize).toBe("20.8px");
    expect(style(2).fontSize).toBe("16px");
    for (const line of [0, 1, 2, 3]) expect(style(line).fontWeight).toBe("700");
    expect(style(4).fontWeight).not.toBe("700");
  });

  test("heading text lines up with body text; the hidden # hangs left of it", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 0, 5);
    expect(charLeft(view, 0, 3)).toBeCloseTo(charLeft(view, 1, 0), 0);
    expect(snapshotOf(view).lines[0]?.text).toBe("## 標題");
    expect(showsSource(view, 0)).toBe(false);
    const mark = markOf(view, 0).getBoundingClientRect();
    expect(mark.right).toBeLessThanOrEqual(charLeft(view, 0, 3) + 0.5);
  });

  test("the heading the caret is in shows its level left of the text, but not beside its raw #", async () => {
    const view = mount("# 一\n## 二\n###### 六\n正文");
    await mouse.move(5, 700);
    await placeCaret(view, 3, 1);
    const before = measureLayout(view.element);
    expect([0, 1, 2].map((line) => levelOf(view, line))).toEqual(["", "", ""]);
    for (const [line, column, level] of [
      [0, 3, "H1"],
      [1, 4, "H2"],
      [2, 8, "H6"],
    ] as const) {
      await placeCaret(view, line, column);
      expect(showsSource(view, line)).toBe(false);
      expect([0, 1, 2].map((at) => levelOf(view, at)).join("")).toBe(level);
      await placeCaret(view, line, 0);
      expect(showsSource(view, line)).toBe(true);
      expect(levelOf(view, line)).toBe("");
    }
    expect(measureLayout(view.element)).toEqual(before);
    await placeCaret(view, 0, 3);
    view.element.blur();
    await view.settled();
    expect(levelOf(view, 0)).toBe("");
  });

  test("pointing at a heading with nothing under it shows its level; a press on it puts the caret before the text", async () => {
    const view = mount("正文\n## 標題文字");
    view.element.parentElement?.style.setProperty("padding-inline-start", "80px");
    await placeCaret(view, 0, 1);
    const line = lineAt(view, 1).getBoundingClientRect();
    await mouse.move(line.left + 5, line.bottom - 8);
    expect(levelOf(view, 1)).toBe("H2");
    const mark = markOf(view, 1).getBoundingClientRect();
    // On the way there it stays: the space between them is part of it.
    for (const left of [2, 5, 8]) {
      await mouse.move(mark.right - left, line.bottom - 8);
      expect(levelOf(view, 1)).toBe("H2");
    }
    await mouse.click(mark.right - 12, mark.top + mark.height / 2);
    await view.settled();
    expect(view.state().selection).toEqual(caret(1, 3));
    expect(showsSource(view, 1)).toBe(true);
  });

  test("# with no space after it is plain text", () => {
    const view = mount("#標題");
    expect(snapshotOf(view).lines[0]?.kind.kind).toBe("body");
    expect(getComputedStyle(lineAt(view, 0)).fontSize).toBe("16px");
  });

  test("H1 to H3 keep ink and their letter spacing; H4 to H6 are fainter and spaced; H3 to H6 show capitals", () => {
    const view = mount("# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six\nBody");
    const style = (line: number) => getComputedStyle(lineAt(view, line));
    const INK = "rgb(54, 52, 49)";
    const INK_META = "rgb(146, 144, 141)";
    expect([0, 1, 2, 3, 4, 5, 6].map((line) => style(line).color)).toEqual([
      INK,
      INK,
      INK,
      INK_META,
      INK_META,
      INK_META,
      INK,
    ]);
    for (const line of [0, 1, 6]) expect(style(line).textTransform).toBe("none");
    for (const line of [0, 1, 2, 6]) expect(style(line).letterSpacing).toBe("normal");
    for (const line of [2, 3, 4, 5]) {
      expect(style(line).textTransform).toBe("uppercase");
      expect(style(line).fontSize).toBe("16px");
      expect(style(line).fontWeight).toBe("700");
    }
    // 0.06em of the 16px body.
    for (const line of [3, 4, 5]) {
      expect(Number.parseFloat(style(line).letterSpacing)).toBeCloseTo(0.96, 2);
    }
    // The file keeps the case it was written in.
    expect(view.text()).toBe("# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six\nBody");
  });

  test.each([
    { level: 1, above: 28 },
    { level: 2, above: 20 },
    { level: 3, above: 12 },
    { level: 6, above: 12 },
  ])(
    "the ## of a wrapped H$level sits on its first row, $above px below the line before",
    async ({ level, above }) => {
      // Narrow enough for the heading to wrap.
      await page.viewport(414, 896);
      const heading = `${"#".repeat(level)} 標題寫得很長很長，長到一行放不下，要換到第二行才寫得完，再多寫幾個字。`;
      const view = mount(`${heading}\n正文\n${heading}\n正文`);
      // The note's first line leaves no room above.
      for (const [index, gap] of [
        [0, 0],
        [2, above],
      ] as const) {
        const line = lineAt(view, index).getBoundingClientRect();
        const rows = rowsOf(view, index);
        expect(rows.bottom - rows.top).toBeGreaterThan(rowHeight(view, index) * 1.5);
        await placeCaret(view, index, level + 3);
        expect(showsSource(view, index)).toBe(false);
        expect(markOf(view, index).getBoundingClientRect().top).toBeCloseTo(line.top + gap, 0);
        await placeCaret(view, index, 0);
        expect(showsSource(view, index)).toBe(true);
        const mark = markOf(view, index).getBoundingClientRect();
        expect(mark.top).toBeCloseTo(line.top + gap, 0);
        expect(mark.height).toBeCloseTo(rowHeight(view, index), 0);
        expect(Math.abs(mark.top - rows.top)).toBeLessThan(1);
      }
    },
  );

  test("copying an H3 copies the case it was written in, not the capitals it shows", () =>
    withClipboard(async () => {
      const view = mount("### Notes on tools\nBody");
      await selectRange(view, range([0, 4], [0, 18]));
      await userEvent.copy();
      const target = document.createElement("textarea");
      let pasted = "";
      target.addEventListener("paste", (event) => {
        pasted = event.clipboardData?.getData("text/plain") ?? "";
        event.preventDefault();
      });
      document.body.append(target);
      target.focus();
      await userEvent.paste();
      target.remove();
      expect(pasted).toBe("Notes on tools");
    }));

  test("with the caret at the start of a heading, the faint ## shows instead and the text stays put", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 1, 1);
    const textLeft = charLeft(view, 0, 3);
    for (const column of [0, 1, 3]) {
      await placeCaret(view, 0, column);
      expect(showsSource(view, 0)).toBe(true);
      expect(charLeft(view, 0, 3)).toBe(textLeft);
    }
    const source = markOf(view, 0).getBoundingClientRect();
    expect(source.right).toBeLessThanOrEqual(textLeft + 0.5);
    expect(getComputedStyle(markOf(view, 0)).color).toBe("rgb(170, 168, 165)");

    await placeCaret(view, 0, 4);
    expect(showsSource(view, 0)).toBe(false);
  });

  test("Home on a heading reveals the ##, and moving away hides it again", async () => {
    const view = mount("## 標題文字\n正文");
    await placeCaret(view, 0, 5);
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection.focus.column).toBeLessThanOrEqual(3);
    expect(showsSource(view, 0)).toBe(true);
    await userEvent.keyboard("{ArrowDown}");
    await view.settled();
    expect(view.state().selection.focus.line).toBe(1);
    expect(showsSource(view, 0)).toBe(false);
  });
});

describe("a heading is far from the text before it and close to its own", () => {
  const LEVELS = [
    { level: 1, above: 28 },
    { level: 2, above: 20 },
    { level: 3, above: 12 },
    { level: 4, above: 12 },
    { level: 5, above: 12 },
    { level: 6, above: 12 },
  ];

  /** From the last row of `line`'s text to the first row of `next`'s. */
  const gapBetween = (view: EditorView, line: number, next: number) =>
    rowsOf(view, next).top - rowsOf(view, line).bottom;

  /** How far `actual` is from `expected`; within 1 is as near as glyph boxes, rounded to a pixel, tell. */
  const off = (actual: number, expected: number) => Math.abs(actual - expected);

  test.each(LEVELS)(
    "with no blank lines around it, an H$level is $above px below and 4px above the text",
    ({ level, above }) => {
      const view = mount(`上一段\n${"#".repeat(level)} 標題\n內文`);
      expect(off(gapBetween(view, 0, 1), above)).toBeLessThan(1);
      expect(off(gapBetween(view, 1, 2), 4)).toBeLessThan(1);
    },
  );

  test.each(LEVELS)(
    "with blank lines around it, an H$level has their 16px on top of its own room",
    ({ level, above }) => {
      const view = mount(`上一段\n\n${"#".repeat(level)} 標題\n\n內文`);
      expect(off(gapBetween(view, 0, 2), above + 16)).toBeLessThan(1);
      expect(off(gapBetween(view, 2, 4), 20)).toBeLessThan(1);
    },
  );

  test("a heading right under another keeps both headings' room", () => {
    const view = mount("上一段\n# 一\n## 二\n### 三\n內文");
    expect(off(gapBetween(view, 1, 2), 4 + 20)).toBeLessThan(1);
    expect(off(gapBetween(view, 2, 3), 4 + 12)).toBeLessThan(1);
  });

  test.each([1, 2, 3])("an H%i on the note's first line leaves no room above it", (level) => {
    const view = mount(`${"#".repeat(level)} 標題\n內文\n${"#".repeat(level)} 標題`);
    expect(off(rowsOf(view, 0).top - view.element.getBoundingClientRect().top, 0)).toBeLessThan(1);
    expect(off(gapBetween(view, 0, 1), 4)).toBeLessThan(1);
  });

  test("a heading gains its room when a line goes in above it, and loses it once first again", async () => {
    const view = mount("## 標題\n內文");
    const top = () => rowsOf(view, view.state().note.lines.length - 2).top;
    const first = top();
    await placeCaret(view, 0, 0);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(view.text()).toBe("\n## 標題\n內文");
    expect(off(top() - first, 16 + 20)).toBeLessThan(1);
    await userEvent.keyboard("{Backspace}");
    await view.settled();
    expect(view.text()).toBe("## 標題\n內文");
    expect(off(top() - first, 0)).toBeLessThan(1);
  });

  test("a blank line put before or after a heading moves the text below by that line only", async () => {
    const view = mount("上一段\n## 標題\n內文");
    const last = () => rowsOf(view, view.state().note.lines.length - 1).top;
    const before = last();
    await placeCaret(view, 0, 3);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(view.text()).toBe("上一段\n\n## 標題\n內文");
    expect(off(last() - before, 16)).toBeLessThan(1);
    await placeCaret(view, 2, 5);
    await userEvent.keyboard("{Enter}");
    await view.settled();
    expect(view.text()).toBe("上一段\n\n## 標題\n\n內文");
    expect(off(last() - before, 32)).toBeLessThan(1);
  });
});

describe("the layout does not jump", () => {
  const NOTE = [
    "# 為什麼我還在用紙本",
    "",
    "第一段的文字，寫得長一點讓它可以自動換行，看看游標經過的時候版面會不會動。English words too.",
    "第二行緊接著。",
    "",
    "",
    "## 第二節",
    "### 小節",
    "#### Subsection",
    "最後一段。",
  ].join("\n");

  // 22 presses, each checked before the next, so one call to the browser
  // each (see ONE_CALL_AT_A_TIME_TIMEOUT_MS).
  test(
    "moving the caret between any two lines, and to a heading's start and away, moves nothing",
    async ({ signal }) => {
      const view = mount(NOTE);
      await placeCaret(view, 2, 3);
      const before = measureLayout(view.element);
      const keys = [
        "{ArrowUp}",
        "{ArrowUp}",
        "{Home}",
        "{ArrowRight}",
        "{End}",
        ...Array<string>(9).fill("{ArrowDown}"),
        "{Home}",
        "{ArrowLeft}",
        "{ArrowUp}",
        "{Home}",
        "{ArrowLeft}",
        "{ArrowLeft}",
        "{ArrowUp}",
      ];
      for (const key of whileRunning(signal, keys)) {
        await userEvent.keyboard(key);
        await view.settled();
        expect(measureLayout(view.element), `after ${key}`).toEqual(before);
      }
      for (let line = 0; line < 10; line++) {
        for (const column of whileRunning(signal, [0, 1, 2, 3])) {
          if (column > (view.state().note.lines[line]?.text.length ?? 0)) continue;
          await placeCaret(view, line, column);
          expect(measureLayout(view.element), `at ${line}:${column}`).toEqual(before);
        }
      }
    },
    ONE_CALL_AT_A_TIME_TIMEOUT_MS,
  );
});

describe("editing a heading", () => {
  test("typing at the end of a heading adds to it", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 0, 5);
    await userEvent.keyboard("ABC");
    await view.settled();
    expect(view.text()).toBe("## 標題ABC\n正文");
    expect(snapshotOf(view).lines[0]?.kind.kind).toBe("heading");
    expect(view.state().selection).toEqual(caret(0, 8));
  });

  test("typing right after the ## puts the text at the start of the heading", async () => {
    const view = mount("## 標題");
    await placeCaret(view, 0, 3);
    await userEvent.keyboard("新");
    await view.settled();
    expect(view.text()).toBe("## 新標題");
    expect(view.state().selection).toEqual(caret(0, 4));
  });

  test("typing # and a space at the start of body text turns it into a heading", async () => {
    const view = mount("標題");
    await placeCaret(view, 0, 0);
    await userEvent.keyboard("#");
    await view.settled();
    expect(snapshotOf(view).lines[0]?.kind.kind).toBe("body");
    await userEvent.keyboard(" ");
    await view.settled();
    expect(view.text()).toBe("# 標題");
    expect(snapshotOf(view).lines[0]?.kind).toEqual({ kind: "heading", level: 1 });
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("right after the ##, the DOM caret is in the heading text, where an IME composes", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 0, 3);
    const focus = document.getSelection()?.focusNode ?? panic("no selection");
    expect(focus.parentElement?.closest(".kushi-heading-mark")).toBeNull();
    expect(focus.textContent).toBe("標題");
  });

  test.runIf(inChromium)(
    "composing right after the ## puts the composed text at the start of the heading",
    async () => {
      const view = mount("## 標題\n正文");
      await placeCaret(view, 0, 3);
      const compose = (text: string) =>
        cdp().send("Input.imeSetComposition", {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
      await compose("ㄒ");
      await compose("新");
      expect(snapshotOf(view).lines[0]?.spans[0]).toEqual({
        from: 0,
        to: 3,
        role: "heading-mark",
        styles: [],
      });
      await cdp().send("Input.insertText", { text: "新" });
      await view.settled();
      expect(view.text()).toBe("## 新標題\n正文");
      expect(snapshotOf(view).lines[0]?.kind.kind).toBe("heading");
      expect(snapshotOf(view).lines[0]?.spans[0]).toEqual({
        from: 0,
        to: 3,
        role: "heading-mark",
        styles: [],
      });
      expect(view.state().selection).toEqual(caret(0, 4));
    },
  );

  test.each(["#", "# ", "## ", "###"])(
    "a heading with no text yet (%j) keeps a line of its own height, above the next line",
    async (typed) => {
      const view = mount("正文\n## 第二節");
      await placeCaret(view, 0, 2);
      await userEvent.keyboard(`{Enter}${typed}`);
      await view.settled();
      expect(view.text()).toBe(`正文\n${typed}\n## 第二節`);
      expect(snapshotOf(view).lines[1]?.kind.kind).toBe("heading");
      const empty = lineAt(view, 1).getBoundingClientRect();
      const next = lineAt(view, 2).getBoundingClientRect();
      expect(empty.height).toBeGreaterThan(20);
      expect(empty.bottom).toBeLessThanOrEqual(next.top + 0.5);
      expect(view.state().selection).toEqual(caret(1, typed.length));
      const focus = document.getSelection()?.focusNode ?? panic("no selection");
      const inMark = (focus instanceof Element ? focus : focus.parentElement)?.closest(
        ".kushi-heading-mark",
      );
      expect(inMark).toBeNull();
      await userEvent.keyboard("新");
      await view.settled();
      expect(view.text()).toBe(`正文\n${typed}新\n## 第二節`);
      expect(view.state().selection).toEqual(caret(1, typed.length + 1));
    },
  );

  test.runIf(inChromium)(
    "composing on a heading with no text yet puts the composed text after the mark",
    async () => {
      const view = mount("正文\n# \n## 第二節");
      await placeCaret(view, 1, 2);
      const compose = (text: string) =>
        cdp().send("Input.imeSetComposition", {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        });
      await compose("ㄒ");
      await compose("新");
      expect(snapshotOf(view).lines[1]?.spans[0]).toEqual({
        from: 0,
        to: 2,
        role: "heading-mark",
        styles: [],
      });
      await cdp().send("Input.insertText", { text: "新" });
      await view.settled();
      expect(view.text()).toBe("正文\n# 新\n## 第二節");
      expect(view.state().selection).toEqual(caret(1, 3));
    },
  );

  test("Backspace after the space turns the heading back into body text", async () => {
    const view = mount("## 標題");
    await placeCaret(view, 0, 3);
    await userEvent.keyboard("{Backspace}");
    await view.settled();
    expect(view.text()).toBe("##標題");
    expect(snapshotOf(view).lines[0]?.kind.kind).toBe("body");
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("Shift+arrows select heading text and typing replaces it", async () => {
    const view = mount("## 標題文字");
    await placeCaret(view, 0, 7);
    await userEvent.keyboard("{Shift>}{ArrowLeft}{ArrowLeft}{/Shift}");
    await view.settled();
    expect(view.state().selection).toEqual({
      anchor: { line: 0, column: 7 },
      focus: { line: 0, column: 5 },
    });
    await userEvent.keyboard("X");
    await view.settled();
    expect(view.text()).toBe("## 標題X");
  });
});

/** The DOM selection's text: what the browser draws as selected, hidden text left out. */
const drawnSelection = () => document.getSelection()?.toString() ?? "";

const range = (anchor: [number, number], focus: [number, number]): Selection => ({
  anchor: { line: anchor[0], column: anchor[1] },
  focus: { line: focus[0], column: focus[1] },
});

describe("moving through a heading's mark", () => {
  test("ArrowLeft stops at every column of the #, and ArrowRight comes back the same way", async () => {
    const view = mount("# 在咖啡店寫字的一年\n正文");
    await placeCaret(view, 0, 3);
    expect(showsSource(view, 0)).toBe(false);
    const before = measureLayout(view.element);
    for (const column of [2, 1, 0]) {
      await userEvent.keyboard("{ArrowLeft}");
      await view.settled();
      expect(view.state().selection).toEqual(caret(0, column));
      expect(showsSource(view, 0)).toBe(true);
      expect(measureLayout(view.element), `at ${column}`).toEqual(before);
    }
    for (const column of [1, 2, 3]) {
      await userEvent.keyboard("{ArrowRight}");
      await view.settled();
      expect(view.state().selection).toEqual(caret(0, column));
      expect(measureLayout(view.element), `at ${column}`).toEqual(before);
    }
    expect(showsSource(view, 0)).toBe(false);
  });

  test.each(["## 標題", "###### 六級"])(
    "in %s, ArrowLeft and ArrowRight stop exactly once at every column",
    async (text) => {
      const view = mount(text);
      await placeCaret(view, 0, text.length);
      for (let column = text.length - 1; column >= 0; column--) {
        await userEvent.keyboard("{ArrowLeft}");
        await view.settled();
        expect(view.state().selection).toEqual(caret(0, column));
      }
      for (let column = 1; column <= text.length; column++) {
        await userEvent.keyboard("{ArrowRight}");
        await view.settled();
        expect(view.state().selection).toEqual(caret(0, column));
      }
    },
  );

  test("ArrowRight from the end of the line before a heading stops at column 0 of its mark", async () => {
    const view = mount("正文\n\n## 標題");
    await placeCaret(view, 1, 0);
    for (const column of [0, 1, 2, 3, 4]) {
      await userEvent.keyboard("{ArrowRight}");
      await view.settled();
      expect(view.state().selection).toEqual(caret(2, column));
    }
    await placeCaret(view, 2, 0);
    await userEvent.keyboard("{ArrowLeft}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(1, 0));
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    await view.settled();
    expect(view.state().selection).toEqual(range([1, 0], [2, 1]));
  });

  test("Shift+ArrowLeft selects into the mark: the # shows and the selected part is drawn selected", async () => {
    const view = mount("# 在咖啡店\n正文");
    await placeCaret(view, 0, 3);
    const before = measureLayout(view.element);
    const steps: [number, string][] = [
      [2, "在"],
      [1, " 在"],
      [0, "# 在"],
    ];
    for (const [column, drawn] of steps) {
      await userEvent.keyboard("{Shift>}{ArrowLeft}{/Shift}");
      await view.settled();
      expect(view.state().selection).toEqual(range([0, 3], [0, column]));
      expect(showsSource(view, 0)).toBe(true);
      expect(drawnSelection()).toBe(drawn);
      expect(measureLayout(view.element), `at ${column}`).toEqual(before);
    }
    expect(getComputedStyle(markOf(view, 0), "::selection").backgroundColor).toBe(
      "rgba(68, 99, 138, 0.22)",
    );
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{/Shift}");
    await view.settled();
    expect(view.state().selection).toEqual(range([0, 3], [0, 2]));
  });

  test("a selection over heading text only keeps the # hidden; across lines, only headings whose mark is selected show theirs", async () => {
    const view = mount("# 在咖啡店\n正文\n## 第二節\n### 小節\n結尾");
    await placeCaret(view, 4, 0);
    const before = measureLayout(view.element);
    await selectRange(view, range([0, 3], [0, 5]));
    expect(showsSource(view, 0)).toBe(false);
    expect(measureLayout(view.element)).toEqual(before);

    await selectRange(view, range([0, 3], [3, 2]));
    expect(showsSource(view, 0)).toBe(false);
    expect(showsSource(view, 2)).toBe(true);
    expect(showsSource(view, 3)).toBe(true);
    expect(drawnSelection()).toBe("咖啡店\n正文\n## 第二節\n##");
    expect(measureLayout(view.element)).toEqual(before);

    await selectRange(view, range([2, 5], [3, 5]));
    expect(showsSource(view, 2)).toBe(false);
    expect(showsSource(view, 3)).toBe(true);
    expect(measureLayout(view.element)).toEqual(before);
  });
});

describe("Home on a heading", () => {
  test("goes to the start of the heading text, then to column 0", async () => {
    const view = mount("## 標題文字\n正文");
    await placeCaret(view, 0, 6);
    const before = measureLayout(view.element);
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 3));
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 0));
    expect(showsSource(view, 0)).toBe(true);
    expect(measureLayout(view.element)).toEqual(before);
  });

  test("from inside the mark goes straight to column 0", async () => {
    const view = mount("## 標題文字");
    await placeCaret(view, 0, 2);
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 0));
  });

  test("Shift+Home selects by the same two steps", async () => {
    const view = mount("## 標題文字");
    await placeCaret(view, 0, 6);
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    await view.settled();
    expect(view.state().selection).toEqual(range([0, 6], [0, 3]));
    await userEvent.keyboard("{Shift>}{Home}{/Shift}");
    await view.settled();
    expect(view.state().selection).toEqual(range([0, 6], [0, 0]));
    expect(showsSource(view, 0)).toBe(true);
    expect(drawnSelection()).toBe("## 標題文");
  });

  test("on a later visual line of a wrapped heading goes to the start of that visual row", async () => {
    const text = `# ${"很長的標題".repeat(12)}`;
    const view = mount(text);
    view.element.parentElement?.style.setProperty("inline-size", "240px");
    const lastRow = charTop(view, 0, text.length - 1);
    expect(lastRow).toBeGreaterThan(charTop(view, 0, 2) + 10);
    let rowStart = text.length - 1;
    while (charTop(view, 0, rowStart - 1) === lastRow) rowStart--;
    await placeCaret(view, 0, text.length);
    for (let press = 0; press < 2; press++) {
      await userEvent.keyboard("{Home}");
      await view.settled();
      expect(view.state().selection).toEqual(caret(0, rowStart));
    }
    await placeCaret(view, 0, 5);
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("at the start of the second visual row of a wrapped heading stays on that row", async () => {
    const text = `# ${"很長的標題".repeat(12)}`;
    const view = mount(text);
    view.element.parentElement?.style.setProperty("inline-size", "240px");
    let rowStart = 3;
    while (charTop(view, 0, rowStart) === charTop(view, 0, 2)) rowStart++;
    await placeCaret(view, 0, rowStart);
    await userEvent.keyboard("{Home}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, rowStart));
  });
});

describe("dragging the mouse into a heading's mark", () => {
  test("past the # to the margin selects through column 0", async () => {
    const view = mount("# 在咖啡店寫字的一年\n正文");
    view.element.parentElement?.style.setProperty("padding-inline-start", "120px");
    await placeCaret(view, 1, 0);
    const before = measureLayout(view.element);
    const line = lineAt(view, 0).getBoundingClientRect();
    const y = line.top + line.height / 2;
    const charAt = (column: number) => charLeft(view, 0, column);
    await mouse.down(charAt(8) + 1, y);
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 8));
    for (const x of [charAt(5), charAt(2) + 2, charAt(2) - 2]) await mouse.move(x, y);
    const hash = markOf(view, 0).getBoundingClientRect();
    await mouse.move(hash.left + 2, y);
    await view.settled();
    expect(view.state().selection).toEqual(range([0, 8], [0, 0]));
    for (const x of [hash.left - 10, hash.left - 60]) {
      await mouse.move(x, y);
      await view.settled();
      expect(view.state().selection).toEqual(range([0, 8], [0, 0]));
      expect(drawnSelection()).toBe("# 在咖啡店寫字");
    }
    await mouse.up(hash.left - 60, y);
    await view.settled();
    expect(view.state().selection).toEqual(range([0, 8], [0, 0]));
    expect(showsSource(view, 0)).toBe(true);
    expect(measureLayout(view.element)).toEqual(before);
  });
});

describe("dragging the mouse up and down in the margin left of a heading", () => {
  test("keeps the # selected wherever the pointer goes on or above the heading's row", async () => {
    const view = mount("# 在咖啡店寫字的一年\n正文");
    const container = view.element.parentElement ?? panic("no container");
    container.style.setProperty("padding-inline-start", "120px");
    container.style.setProperty("padding-block-start", "40px");
    await placeCaret(view, 1, 0);
    const line = lineAt(view, 0).getBoundingClientRect();
    const margin = markOf(view, 0).getBoundingClientRect().left - 40;
    await mouse.down(charLeft(view, 0, 8) + 1, line.top + line.height / 2);
    for (const y of [line.top - 20, line.top + 4, line.top + line.height / 2, line.top - 4]) {
      await mouse.move(margin, y);
      await view.settled();
      expect(view.state().selection).toEqual(range([0, 8], [0, 0]));
      expect(drawnSelection()).toBe("# 在咖啡店寫字");
    }
    await mouse.up(margin, line.top - 4);
    await view.settled();
  });
});
