import { afterEach, describe, expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import type { EditorView } from "./index.ts";
import { lineAt, measureLayout, mountForTest as mount, placeCaret, unmountAll } from "./testing.ts";

afterEach(() => {
  vi.restoreAllMocks();
  unmountAll();
});

const INK = "rgb(42, 42, 42)";
const INK_FAINT = "rgb(179, 176, 170)";
const LINE_STRONG = "rgb(201, 198, 192)";

const LINE = "前面[文字](https://example.com)後面";

/** What line `line` shows on screen: hidden source is left out. */
const shown = (view: EditorView, line: number): string => lineAt(view, line).innerText;

/** The element drawing the (first) link on `line`. */
const linkAt = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).querySelector<HTMLElement>(".kushi-link") ?? panic(`no link on ${line}`);

/** The element drawing the text of the (first) link on `line`. */
const linkTextAt = (view: EditorView, line: number): HTMLElement =>
  linkAt(view, line).querySelector<HTMLElement>(".kushi-link-text") ??
  panic(`no link text on ${line}`);

describe("external links", () => {
  test("a link shows only its text, in the text colour, with a faint line-strong underline", async () => {
    const view = mount(`${LINE}\n下一行`);
    await placeCaret(view, 1, 0);
    expect(lineAt(view, 0).textContent).toBe(LINE);
    expect(shown(view, 0)).toBe("前面文字後面");
    const style = getComputedStyle(linkTextAt(view, 0));
    expect(style.color).toBe(INK);
    expect(style.textDecorationLine).toBe("underline");
    expect(style.textDecorationColor).toBe(LINE_STRONG);
  });

  test("with the caret anywhere from before [ to after ), the whole link shows its source, faint", async () => {
    const view = mount(`${LINE}\n下一行`);
    for (const column of [2, 3, 10, 27]) {
      await placeCaret(view, 0, column);
      expect(shown(view, 0)).toBe(LINE);
    }
    const marks = linkAt(view, 0).querySelectorAll(".kushi-link-mark");
    for (const mark of marks) expect(getComputedStyle(mark).color).toBe(INK_FAINT);
    for (const column of [1, 28]) {
      await placeCaret(view, 0, column);
      expect(shown(view, 0)).toBe("前面文字後面");
    }
    await placeCaret(view, 1, 0);
    expect(shown(view, 0)).toBe("前面文字後面");
  });

  test("moving the caret in with the arrow keys expands the link; moving out collapses it", async () => {
    const view = mount(`${LINE}\n下一行`);
    await placeCaret(view, 0, 29);
    await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
    await expect.poll(() => shown(view, 0)).toBe(LINE);
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => shown(view, 0)).toBe("前面文字後面");
  });

  test("a selection that covers a link expands it, so what is highlighted is what is copied", async () => {
    const view = mount(`第一行\n${LINE}\n下一行`);
    view.select({ anchor: { line: 0, column: 1 }, focus: { line: 2, column: 1 } });
    await expect.poll(() => shown(view, 1)).toBe(LINE);
    expect(document.getSelection()?.toString()).toContain(LINE);
    let copied = "";
    document.addEventListener(
      "copy",
      (event) => (copied = event.clipboardData?.getData("text/plain") ?? ""),
      { once: true },
    );
    await userEvent.copy();
    expect(copied).toBe(`一行\n${LINE}\n下`);
  });

  test("a bare URL is a link shown in full, with the same underline", () => {
    const view = mount("見 https://example.com/a 這裡");
    expect(linkAt(view, 0).textContent).toBe("https://example.com/a");
    expect(shown(view, 0)).toBe("見 https://example.com/a 這裡");
    expect(getComputedStyle(linkTextAt(view, 0)).textDecorationColor).toBe(LINE_STRONG);
  });

  test("Ctrl/Cmd+click opens the link in a new tab without moving the caret", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const view = mount(`${LINE}\n下一行`);
    await placeCaret(view, 1, 0);
    await userEvent.click(linkAt(view, 0), { modifiers: ["ControlOrMeta"] });
    expect(open).toHaveBeenCalledWith("https://example.com/", "_blank", "noopener,noreferrer");
    expect(view.state().selection).toEqual({
      anchor: { line: 1, column: 0 },
      focus: { line: 1, column: 0 },
    });
    expect(shown(view, 0)).toBe("前面文字後面");
  });

  test("a plain click only places the caret, which expands the link", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const view = mount(`${LINE}\n下一行`);
    await placeCaret(view, 1, 0);
    await userEvent.click(linkAt(view, 0));
    await expect.poll(() => view.state().selection.focus.line).toBe(0);
    expect(open).not.toHaveBeenCalled();
    expect(shown(view, 0)).toBe(LINE);
  });

  test("Ctrl/Cmd+click on a link that is not http(s) or mailto opens nothing", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const view = mount("[危險](javascript:alert(1))\n下一行");
    await placeCaret(view, 1, 0);
    await userEvent.click(linkAt(view, 0), { modifiers: ["ControlOrMeta"] });
    expect(open).not.toHaveBeenCalled();
  });
});

describe("internal links", () => {
  const NOTE = "見[[筆記]]、[[筆記|別名]]和[[筆記#標題]]。\n下一行";
  const COLLAPSED = ["筆記", "別名", "筆記 › 標題"];

  /** The elements drawing the links on `line`. */
  const linksAt = (view: EditorView, line: number): HTMLElement[] => [
    ...lineAt(view, line).querySelectorAll<HTMLElement>(".kushi-link"),
  ];

  /** What `link` shows on screen, each separator as what its ::before draws. */
  const drawn = (link: HTMLElement): string => {
    let text = "";
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node instanceof Element) {
        const before = getComputedStyle(node, "::before").content;
        // ::before's content is a quoted string, such as `" › "`.
        if (before !== "none" && before !== "normal") text += before.slice(1, -1);
      } else if (node.parentElement?.checkVisibility() === true) {
        text += node.textContent ?? "";
      }
    }
    return text;
  };

  test("[[note]] shows the note, [[note|alias]] the alias, [[note#heading]] 'note › heading', underlined", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 0);
    expect(lineAt(view, 0).textContent).toBe(NOTE.split("\n")[0]);
    expect(linksAt(view, 0).map(drawn)).toEqual(COLLAPSED);
    for (const link of linksAt(view, 0)) {
      const text = link.querySelector(".kushi-link-text") ?? panic("no link text");
      expect(getComputedStyle(text).color).toBe(INK);
      expect(getComputedStyle(text).textDecorationColor).toBe(LINE_STRONG);
    }
  });

  test("with the caret in it, an internal link shows its source, faint; leaving collapses it", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 20);
    const heading = linksAt(view, 0)[2] ?? panic("no third link");
    expect(drawn(heading)).toBe("[[筆記#標題]]");
    const separator = heading.querySelector(".kushi-link-separator") ?? panic("no separator");
    expect(getComputedStyle(separator).color).toBe(INK_FAINT);
    await placeCaret(view, 1, 0);
    expect(linksAt(view, 0).map(drawn)).toEqual(COLLAPSED);
  });

  test("moving the caret anywhere outside the links moves nothing", async () => {
    const lines = [
      ...NOTE.split("\n"),
      "  - 清單裡的 [[筆記#標題|別名]] 和 ![[圖.png]]",
      "最後一行。",
    ];
    const view = mount(lines.join("\n"));
    await placeCaret(view, 1, 0);
    await document.fonts.ready;
    const before = measureLayout(view.element);
    // Each line's columns outside its links and not right at their edges.
    const outside = [
      [0, 28],
      [0, 1, 2, 3],
      [4, 8, 22, 30, 34],
      [0, 5],
    ];
    for (const [line, columns] of outside.entries()) {
      for (const column of columns) {
        await placeCaret(view, line, column);
        expect(measureLayout(view.element), `at ${line}:${column}`).toEqual(before);
      }
    }
  });

  test("an embed ![[ ]] is plain text", () => {
    const view = mount("![[圖.png]]");
    expect(linksAt(view, 0)).toEqual([]);
    expect(shown(view, 0)).toBe("![[圖.png]]");
  });

  test("a plain click only places the caret; Ctrl/Cmd+click opens nothing", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const view = mount(NOTE);
    await placeCaret(view, 1, 0);
    const [note, alias] = linksAt(view, 0);
    await userEvent.click(note ?? panic("no link"), { modifiers: ["ControlOrMeta"] });
    await userEvent.click(alias ?? panic("no link"));
    await expect.poll(() => view.state().selection.focus.line).toBe(0);
    expect(open).not.toHaveBeenCalled();
    expect(view.text()).toBe(NOTE);
  });
});
