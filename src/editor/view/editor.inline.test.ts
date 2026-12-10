import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "../../lib/result/index.ts";
import { caret } from "../core/index.ts";
import type { EditorView } from "./index.ts";
import { lineAt, measureLayout, mountForTest as mount, placeCaret, unmountAll } from "./testing.ts";

afterEach(unmountAll);

const INK = "rgb(42, 42, 42)";
const INK_FAINT = "rgb(179, 176, 170)";
const CODE_BG = "rgb(236, 235, 231)";

/** The computed style of the character at `line`, `column`. */
const styleAt = (view: EditorView, line: number, column: number): CSSStyleDeclaration => {
  const walker = document.createTreeWalker(lineAt(view, line), NodeFilter.SHOW_TEXT);
  let remaining = column;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (remaining < length) {
      return getComputedStyle(node.parentElement ?? panic("a text node without a parent"));
    }
    remaining -= length;
  }
  return panic(`no character at ${line}:${column}`);
};

describe("inline styles", () => {
  test("**bold** is weight 600 and its ** stay, faint", () => {
    const view = mount("一段**粗體**文字");
    expect(lineAt(view, 0).textContent).toBe("一段**粗體**文字");
    expect(styleAt(view, 0, 4).fontWeight).toBe("600");
    expect(styleAt(view, 0, 0).fontWeight).not.toBe("600");
    for (const column of [2, 3, 6, 7]) expect(styleAt(view, 0, column).color).toBe(INK_FAINT);
    expect(styleAt(view, 0, 4).color).toBe(INK);
  });

  test("*italic* uses the font's true italic for English and the kai face for Chinese; * stays faint", () => {
    const view = mount("*斜體 italic*");
    const style = styleAt(view, 0, 1);
    expect(style.fontStyle).toBe("italic");
    expect(style.fontFamily).toContain("Kushi Kai");
    // Chinese is never slanted by synthesis: it takes the kai face instead.
    expect(style.fontSynthesisStyle).toBe("none");
    expect(styleAt(view, 0, 0).color).toBe(INK_FAINT);
    expect(styleAt(view, 0, 10).color).toBe(INK_FAINT);
  });

  test("the kai face matches the text's weight: Light for body text, Bold for bold and headings", () => {
    mount("*斜體*");
    const kaiFaces = new Map<string, string>();
    for (const sheet of document.styleSheets) {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSFontFaceRule && rule.style.fontFamily.includes("Kushi Kai")) {
          kaiFaces.set(rule.style.fontWeight, rule.style.getPropertyValue("src"));
        }
      }
    }
    expect([...kaiFaces.keys()].toSorted()).toEqual(["300", "400", "700"]);
    expect(kaiFaces.get("300")).toContain('local("LXGW WenKai TC Light")');
    expect(kaiFaces.get("400")).toContain('local("LXGW WenKai TC Regular")');
    expect(kaiFaces.get("700")).toContain('local("LXGW WenKai TC Bold")');
  });

  test("`code` is mono at .88em on code-bg, its backticks faint", () => {
    const view = mount("用 `git log` 看");
    const code = styleAt(view, 0, 3);
    expect(code.fontFamily).toContain("monospace");
    expect(code.fontSize).toBe("14.96px");
    const box = lineAt(view, 0).querySelector(".kushi-code") ?? panic("no code element");
    expect(box.textContent).toBe("`git log`");
    expect(getComputedStyle(box).backgroundColor).toBe(CODE_BG);
    expect(styleAt(view, 0, 2).color).toBe(INK_FAINT);
    expect(styleAt(view, 0, 10).color).toBe(INK_FAINT);
  });

  test("unclosed * and ** and 2*3*4 are drawn as plain text", () => {
    const view = mount("**未閉合\n*也是\n2*3*4");
    for (const line of [0, 1, 2]) {
      expect(lineAt(view, line).children).toHaveLength(0);
      expect(styleAt(view, line, 0).color).toBe(INK);
    }
  });

  test("typing * on the next line leaves this line's drawing alone", async () => {
    const view = mount("開頭*斜\n");
    const before = lineAt(view, 0).innerHTML;
    await placeCaret(view, 1, 0);
    await userEvent.keyboard("*");
    expect(view.text()).toBe("開頭*斜\n*");
    expect(lineAt(view, 0).innerHTML).toBe(before);
  });
});

describe("the layout does not jump", () => {
  const NOTE = [
    "## 有**粗體**的標題",
    "一段有**粗體**、*斜體 italic*、`inline code` 的文字，寫得長一點讓它可以自動換行，看看游標經過的時候版面會不會動。",
    "**粗*斜*粗** 和 ***都有*** 還有 `a*b`",
    "",
    "最後一行。",
  ].join("\n");

  test("moving the caret into and out of bold, italic and inline code moves nothing", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 4, 0);
    const before = measureLayout(view.element);
    for (const [line, text] of NOTE.split("\n").entries()) {
      for (let column = 0; column <= text.length; column++) {
        await placeCaret(view, line, column);
        expect(measureLayout(view.element), `at ${line}:${column}`).toEqual(before);
      }
    }
    await placeCaret(view, 1, 0);
    for (const key of [
      ...Array<string>(12).fill("{ArrowRight}"),
      "{ArrowDown}",
      "{End}",
      "{ArrowUp}",
      "{Home}",
      "{ArrowUp}",
    ]) {
      await userEvent.keyboard(key);
      expect(measureLayout(view.element), `after ${key}`).toEqual(before);
    }
  });
});

describe("editing a line with inline styles", () => {
  test("typing inside bold adds bold text; typing the closing * turns the text italic", async () => {
    const view = mount("**粗體** 和 *斜");
    await placeCaret(view, 0, 4);
    await userEvent.keyboard("ab");
    expect(view.text()).toBe("**粗體ab** 和 *斜");
    expect(styleAt(view, 0, 5).fontWeight).toBe("600");
    expect(styleAt(view, 0, 12).fontStyle).toBe("normal");
    await placeCaret(view, 0, 13);
    await userEvent.keyboard("*");
    expect(view.text()).toBe("**粗體ab** 和 *斜*");
    expect(styleAt(view, 0, 12).fontStyle).toBe("italic");
    expect(view.state().selection).toEqual(caret(0, 14));
  });

  test("composing inside bold puts the composed text in the bold text", async () => {
    const view = mount("**粗體**\n下一行");
    await placeCaret(view, 0, 3);
    const compose = (text: string) =>
      cdp().send("Input.imeSetComposition", {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    await compose("ㄒ");
    await compose("新");
    await cdp().send("Input.insertText", { text: "新" });
    await expect.poll(() => view.text()).toBe("**粗新體**\n下一行");
    expect(styleAt(view, 0, 3).fontWeight).toBe("600");
    expect(view.state().selection).toEqual(caret(0, 4));
  });

  test("Shift+arrows select across marks and typing replaces the selection", async () => {
    const view = mount("前**粗體**後");
    await placeCaret(view, 0, 1);
    await userEvent.keyboard("{Shift>}{ArrowRight}{ArrowRight}{ArrowRight}{ArrowRight}{/Shift}");
    await expect
      .poll(() => view.state().selection)
      .toEqual({ anchor: { line: 0, column: 1 }, focus: { line: 0, column: 5 } });
    await userEvent.keyboard("X");
    expect(view.text()).toBe("前X**後");
  });
});
