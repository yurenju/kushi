import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import { caret } from "../core/index.ts";
import type { EditorView } from "./index.ts";
import { lineAt, measureLayout, mountForTest as mount, placeCaret, unmountAll } from "./testing.ts";

afterEach(unmountAll);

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

/** Whether the raw `#`s are showing, rather than the hanging level marker. */
const showsSource = (view: EditorView, line: number) => {
  const mark = markOf(view, line);
  return {
    source: getComputedStyle(mark).visibility === "visible",
    marker: getComputedStyle(mark, "::before").display !== "none",
  };
};

describe("headings", () => {
  test("H1 is 1.5 times the body size, H2 1.2 times, and every level is weight 600", () => {
    const view = mount("# 一\n## 二\n### 三\n###### 六\n正文");
    const style = (line: number) => getComputedStyle(lineAt(view, line));
    expect(lineAt(view, 0).dataset).toMatchObject({ kind: "heading", level: "1" });
    expect(style(0).fontSize).toBe("25.5px");
    expect(style(1).fontSize).toBe("20.4px");
    expect(style(2).fontSize).toBe("17px");
    for (const line of [0, 1, 2, 3]) expect(style(line).fontWeight).toBe("600");
    expect(style(4).fontWeight).not.toBe("600");
  });

  test("heading text lines up with body text; the # hangs left of the margin as a level marker", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 1, 0);
    expect(charLeft(view, 0, 3)).toBeCloseTo(charLeft(view, 1, 0), 0);
    expect(lineAt(view, 0).textContent).toBe("## 標題");
    expect(showsSource(view, 0)).toEqual({ source: false, marker: true });
    expect(getComputedStyle(markOf(view, 0), "::before").content).toBe('"H2"');
    const marker = markOf(view, 0).getBoundingClientRect();
    expect(marker.right).toBeLessThanOrEqual(charLeft(view, 0, 3) + 0.5);
  });

  test("# with no space after it is plain text", () => {
    const view = mount("#標題");
    expect(lineAt(view, 0).dataset["kind"]).toBe("body");
    expect(getComputedStyle(lineAt(view, 0)).fontSize).toBe("17px");
  });

  test("with the caret at the start of a heading, the faint ## shows instead and the text stays put", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 1, 1);
    const textLeft = charLeft(view, 0, 3);
    for (const column of [0, 1, 3]) {
      await placeCaret(view, 0, column);
      expect(showsSource(view, 0)).toEqual({ source: true, marker: false });
      expect(charLeft(view, 0, 3)).toBe(textLeft);
    }
    const source = markOf(view, 0).getBoundingClientRect();
    expect(source.right).toBeLessThanOrEqual(textLeft + 0.5);
    expect(getComputedStyle(markOf(view, 0)).color).toBe("rgb(179, 176, 170)");

    await placeCaret(view, 0, 4);
    expect(showsSource(view, 0)).toEqual({ source: false, marker: true });
  });

  test("Home on a heading reveals the ##, and moving away hides it again", async () => {
    const view = mount("## 標題文字\n正文");
    await placeCaret(view, 0, 5);
    await userEvent.keyboard("{Home}");
    await expect.poll(() => view.state().selection.focus.column).toBeLessThanOrEqual(3);
    expect(showsSource(view, 0)).toEqual({ source: true, marker: false });
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => view.state().selection.focus.line).toBe(1);
    expect(showsSource(view, 0)).toEqual({ source: false, marker: true });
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
    "最後一段。",
  ].join("\n");

  test("moving the caret between any two lines, and to a heading's start and away, moves nothing", async () => {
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
    for (const key of keys) {
      await userEvent.keyboard(key);
      expect(measureLayout(view.element), `after ${key}`).toEqual(before);
    }
    for (let line = 0; line < 9; line++) {
      for (const column of [0, 1, 2, 3]) {
        if (column > (view.state().note.lines[line]?.text.length ?? 0)) continue;
        await placeCaret(view, line, column);
        expect(measureLayout(view.element), `at ${line}:${column}`).toEqual(before);
      }
    }
  });
});

describe("editing a heading", () => {
  test("typing at the end of a heading adds to it", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 0, 5);
    await userEvent.keyboard("ABC");
    expect(view.text()).toBe("## 標題ABC\n正文");
    expect(lineAt(view, 0).dataset["kind"]).toBe("heading");
    expect(view.state().selection).toEqual(caret(0, 8));
  });

  test("typing right after the ## puts the text at the start of the heading", async () => {
    const view = mount("## 標題");
    await placeCaret(view, 0, 3);
    await userEvent.keyboard("新");
    expect(view.text()).toBe("## 新標題");
    expect(view.state().selection).toEqual(caret(0, 4));
  });

  test("typing # and a space at the start of body text turns it into a heading", async () => {
    const view = mount("標題");
    await placeCaret(view, 0, 0);
    await userEvent.keyboard("#");
    expect(lineAt(view, 0).dataset["kind"]).toBe("body");
    await userEvent.keyboard(" ");
    expect(view.text()).toBe("# 標題");
    expect(lineAt(view, 0).dataset).toMatchObject({ kind: "heading", level: "1" });
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("right after the ##, the DOM caret is in the heading text, where an IME composes", async () => {
    const view = mount("## 標題\n正文");
    await placeCaret(view, 0, 3);
    const focus = document.getSelection()?.focusNode ?? panic("no selection");
    expect(focus.parentElement?.closest(".kushi-heading-mark")).toBeNull();
    expect(focus.textContent).toBe("標題");
  });

  test("composing right after the ## puts the composed text at the start of the heading", async () => {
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
    expect(markOf(view, 0).textContent).toBe("## ");
    await cdp().send("Input.insertText", { text: "新" });
    await expect.poll(() => view.text()).toBe("## 新標題\n正文");
    expect(lineAt(view, 0).dataset["kind"]).toBe("heading");
    expect(markOf(view, 0).textContent).toBe("## ");
    expect(view.state().selection).toEqual(caret(0, 4));
  });

  test("Backspace after the space turns the heading back into body text", async () => {
    const view = mount("## 標題");
    await placeCaret(view, 0, 3);
    await userEvent.keyboard("{Backspace}");
    expect(view.text()).toBe("##標題");
    expect(lineAt(view, 0).dataset["kind"]).toBe("body");
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("Shift+arrows select heading text and typing replaces it", async () => {
    const view = mount("## 標題文字");
    await placeCaret(view, 0, 7);
    await userEvent.keyboard("{Shift>}{ArrowLeft}{ArrowLeft}{/Shift}");
    await expect
      .poll(() => view.state().selection)
      .toEqual({
        anchor: { line: 0, column: 7 },
        focus: { line: 0, column: 5 },
      });
    await userEvent.keyboard("X");
    expect(view.text()).toBe("## 標題X");
  });
});
