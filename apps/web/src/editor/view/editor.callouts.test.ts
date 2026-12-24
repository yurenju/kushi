import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import type { Position } from "@kushi/core/editor/core/index.ts";
import { panic } from "@kushi/core/lib/result/index.ts";
import { type EditorView, mountEditor } from "./index.ts";
import {
  charBox,
  inChromium,
  lineAt,
  measureLayout,
  mountForTest as mount,
  mouse,
  placeCaret,
  styleAt,
  unmountAll,
  withClipboard,
} from "./testing.ts";
import { snapshotOf } from "./snapshot.ts";

afterEach(unmountAll);

const INK = "rgb(54, 52, 49)";
const INK_FAINT = "rgb(170, 168, 165)";
const INK_QUOTE = "rgb(86, 84, 81)";
const WARN = "rgb(138, 90, 0)";
const DANGER = "rgb(163, 51, 42)";
const CODE_BG = "rgb(228, 226, 222)";
const LABEL = "rgb(219, 217, 213)";
/** `indent` is 1.5em of the 16px body text; `space-2` pads the block above and below. */
const INDENT = 24;
const SPACE_2 = 8;

/** The background drawn behind the innermost callout around `line`: its box and colour. */
const backgroundOf = (view: EditorView, line: number) => {
  const callout = lineAt(view, line).parentElement;
  if (callout === null) return panic(`line ${line} is in no callout`);
  const box = callout.getBoundingClientRect();
  const drawn = getComputedStyle(callout, "::before");
  return {
    left: box.left + parseFloat(drawn.insetInlineStart),
    right: box.right,
    top: box.top,
    bottom: box.bottom,
    color: drawn.backgroundColor,
    radius: drawn.borderTopLeftRadius,
  };
};

const leftOf = (view: EditorView): number => view.element.getBoundingClientRect().left;

/** Whether the character at `line`, `column` takes room and can be seen. */
const isSeen = (view: EditorView, line: number, column: number): boolean => {
  const style = styleAt(view, line, column);
  return (
    style.display !== "none" && style.visibility === "visible" && style.color !== "rgba(0, 0, 0, 0)"
  );
};

describe("a callout", () => {
  test("is one block: its lines share a rounded background, text where a quote's is", () => {
    const view = mount("前\n> [!info] 標題\n> 內容\n>\n> - 項目\n後");
    const back = backgroundOf(view, 1);
    expect(lineAt(view, 4).parentElement).toBe(lineAt(view, 1).parentElement);
    expect(back).toMatchObject({ color: CODE_BG, radius: "6px" });
    expect(back.left).toBeCloseTo(leftOf(view), 0);
    expect(back.top).toBeCloseTo(lineAt(view, 1).getBoundingClientRect().top - SPACE_2, 0);
    expect(back.bottom).toBeCloseTo(lineAt(view, 4).getBoundingClientRect().bottom + SPACE_2, 0);
    expect(charBox(view, 1, 10).left).toBeCloseTo(leftOf(view) + INDENT, 0);
    expect(charBox(view, 2, 2).left).toBeCloseTo(leftOf(view) + INDENT, 0);
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([
      [],
      [1],
      [1],
      [1],
      [1],
      [],
    ]);
  });

  test("shows its title in bold and neither its > nor its [!type]", async () => {
    const view = mount("前\n> [!info]- 標題\n> 內容");
    await placeCaret(view, 0, 0);
    expect([0, 2, 5].map((column) => isSeen(view, 1, column))).toEqual([false, false, false]);
    expect(isSeen(view, 2, 0)).toBe(false);
    expect(styleAt(view, 1, 11)).toMatchObject({ fontWeight: "700", color: INK });
    expect(styleAt(view, 2, 2).color).toBe(INK_QUOTE);
  });

  test("one inside another has a background of its own, from its parent's text", () => {
    const view = mount("> [!info] 外\n> 內容\n> > [!quote] 內\n> > 原稿\n> 外面");
    const outer = backgroundOf(view, 0);
    const inner = backgroundOf(view, 2);
    expect(inner.color).toBe(LABEL);
    expect(inner.left).toBeCloseTo(outer.left + INDENT, 0);
    expect(inner.right).toBeLessThan(outer.right);
    expect(charBox(view, 3, 4).left).toBeCloseTo(leftOf(view) + 2 * INDENT, 0);
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([
      [1],
      [1],
      [1, 2],
      [1, 2],
      [1],
    ]);
  });

  test("without a title shows its type's name, a whole line tall", async () => {
    const view = mount("前\n> [!INFO]\n> 內容");
    await placeCaret(view, 0, 0);
    expect(getComputedStyle(lineAt(view, 1), "::before").content).toBe('"Info"');
    expect(isSeen(view, 1, 3)).toBe(false);
    expect(lineAt(view, 1).getBoundingClientRect().height).toBeCloseTo(27, 0);
  });

  test("has a coloured title and an icon only when its type warns", async () => {
    const types = ["warning", "Caution", "attention", "danger", "error", "failure", "fail"];
    const others = ["missing", "bug", "info", "tip", "不認得"];
    const all = [...types, ...others];
    const view = mount(["前", ...all.map((type) => `> [!${type}] 標題\n`)].join("\n"));
    await placeCaret(view, 0, 0);
    const drawn = all.map((type, index) => {
      const line = 1 + index * 2;
      return [
        type,
        styleAt(view, line, type.length + 6).color,
        getComputedStyle(lineAt(view, line), "::after").content !== "none",
      ];
    });
    expect(drawn).toEqual([
      ["warning", WARN, true],
      ["Caution", WARN, true],
      ["attention", WARN, true],
      ["danger", DANGER, true],
      ["error", DANGER, true],
      ["failure", DANGER, true],
      ["fail", DANGER, true],
      ["missing", DANGER, true],
      ["bug", DANGER, true],
      ["info", INK, false],
      ["tip", INK, false],
      ["不認得", INK, false],
    ]);
  });

  test("leaves the > of a plain quote inside it", async () => {
    const view = mount("前\n> [!info] 標題\n> > 一般引用");
    await placeCaret(view, 0, 0);
    expect([0, 2].map((column) => isSeen(view, 2, column))).toEqual([false, true]);
  });

  test("leaves other quotes as they are, and the outer > of a quote it is in", async () => {
    const view = mount("前\n> 引用\n> [!info] 不是標題\n\n> 引用\n> > [!info] 標題");
    await placeCaret(view, 0, 0);
    expect(isSeen(view, 1, 0)).toBe(true);
    expect(isSeen(view, 2, 0)).toBe(true);
    expect(isSeen(view, 2, 4)).toBe(true);
    expect(isSeen(view, 5, 0)).toBe(true);
    expect(isSeen(view, 5, 2)).toBe(false);
  });
});

describe("the source of a callout", () => {
  test("shows on the title line while the caret is anywhere on it", async () => {
    const view = mount("前\n> [!info]- 標題\n> 內容");
    await placeCaret(view, 1, 13);
    expect([0, 2, 9].map((column) => isSeen(view, 1, column))).toEqual([true, true, true]);
    expect(styleAt(view, 1, 2).color).toBe(INK_FAINT);
    expect(isSeen(view, 2, 0)).toBe(false);
    await placeCaret(view, 0, 0);
    expect(isSeen(view, 1, 2)).toBe(false);
  });

  test("on another line is only its >, and moves no text", async () => {
    const view = mount("前\n> [!info] 標題\n> 內容\n>\n> > [!quote] 內\n> > 原稿");
    await placeCaret(view, 0, 0);
    const before = measureLayout(view.element);
    for (const [line, column] of [
      [2, 0],
      [2, 4],
      [3, 1],
      [5, 4],
    ] as const) {
      await placeCaret(view, line, column);
      const seen = snapshotOf(view).lines.map((shown) => shown.showsCalloutSource);
      expect(seen).toEqual([0, 1, 2, 3, 4, 5].map((index) => index === line));
      expect(isSeen(view, line, 0)).toBe(true);
      expect(measureLayout(view.element)).toEqual(before);
    }
  });

  test("shows on every line a selection reaches", async () => {
    const view = mount("前\n> [!info] 標題\n> 內容\n> 更多");
    view.select({ anchor: { line: 0, column: 0 }, focus: { line: 2, column: 1 } });
    await view.settled();
    const seen = snapshotOf(view).lines.map((line) => line.showsCalloutSource);
    expect(seen).toEqual([false, true, true, false]);
  });

  test("a click on the title puts the caret where it was clicked, and shows it on release", async () => {
    const view = mount("前\n> [!info] 標題文字\n> 內容");
    await placeCaret(view, 0, 0);
    const box = charBox(view, 1, 12);
    await mouse.down(box.left + 1, box.top + box.height / 2);
    await view.settled();
    expect(snapshotOf(view).lines[1]?.showsCalloutSource).toBe(false);
    await mouse.up(box.left + 1, box.top + box.height / 2);
    await expect.poll(() => snapshotOf(view).lines[1]?.showsCalloutSource).toBe(true);
    expect(view.state().selection.focus).toEqual({ line: 1, column: 12 });
  });

  test("a click at the title's start stays in the title: typing there keeps the callout", async () => {
    const view = mount("前\n> [!info] 標題\n> 內容");
    await placeCaret(view, 0, 0);
    const box = charBox(view, 1, 10);
    await mouse.click(box.left + 1, box.top + box.height / 2);
    await view.settled();
    await userEvent.keyboard("新");
    await view.settled();
    expect(view.text()).toBe("前\n> [!info] 新標題\n> 內容");
  });

  test("the arrow keys reach every title, one without text too", async () => {
    const view = mount("前\n> [!info]\n> 內容\n後");
    await placeCaret(view, 0, 0);
    const at: Position[] = [];
    for (let press = 0; press < 3; press++) {
      await userEvent.keyboard("{ArrowDown}");
      await view.settled();
      at.push(view.state().selection.focus);
    }
    // The column on the last line is the browser's: Firefox comes back to the
    // one ↓ started from, Chromium goes on from the start of the text.
    expect(at.slice(0, 2)).toEqual([
      { line: 1, column: 9 },
      { line: 2, column: 2 },
    ]);
    expect(at[2]?.line).toBe(3);
    // As in any quote, ↑ may stop at the `>` of the line it leaves.
    const lines = new Set<number>();
    for (let press = 0; press < 5; press++) {
      await userEvent.keyboard("{ArrowUp}");
      await view.settled();
      lines.add(view.state().selection.focus.line);
    }
    expect([...lines].slice(0, 2)).toEqual([2, 1]);
  });

  test("a note just opened shows none", () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = mountEditor(host, "> [!info] 標題\n> 內容");
    expect(snapshotOf(view).lines.map((line) => line.showsCalloutSource)).toEqual([false, false]);
    view.destroy();
  });
});

describe("editing in a callout", () => {
  test("typing the first line of a quote into a title draws the quote as a callout, and back", async () => {
    const view = mount("前\n>  標題\n> 內容");
    await placeCaret(view, 1, 2);
    await userEvent.keyboard("[[!info]");
    await view.settled();
    expect(view.text()).toBe("前\n> [!info] 標題\n> 內容");
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([[], [1], [1]]);
    await userEvent.keyboard("{Backspace}");
    await view.settled();
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([[], [], []]);
  });

  test("a title typed after a bare [!type] keeps the callout", async () => {
    const view = mount("前\n> [!todo]\n> 內容");
    await placeCaret(view, 1, 9);
    await userEvent.keyboard("字");
    await view.settled();
    expect(view.text()).toBe("前\n> [!todo]字\n> 內容");
    expect(snapshotOf(view).lines[1]?.kind.kind).toBe("callout-title");
  });

  test("Enter goes on with the quote, and leaves it from an empty line", async () => {
    const view = mount("> [!info] 標題");
    await placeCaret(view, 0, 12);
    await userEvent.keyboard("{Enter}內容{Enter}{Enter}後");
    await view.settled();
    expect(view.text()).toBe("> [!info] 標題\n> 內容\n後");
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([[1], [1], []]);
  });

  test("taking out the line that parts two callouts joins them, and undo parts them again", async () => {
    const view = mount("> [!info] 一\n> 內容\n\n> [!tip] 二\n> 內容");
    await placeCaret(view, 2, 0);
    await userEvent.keyboard("{Backspace}");
    await view.settled();
    expect(snapshotOf(view).lines.map((line) => line.kind.kind)).toEqual([
      "callout-title",
      "quote",
      "quote",
      "quote",
    ]);
    await userEvent.keyboard("{Control>}z{/Control}");
    await view.settled();
    expect(snapshotOf(view).lines.map((line) => line.callouts)).toEqual([[1], [1], [], [1], [1]]);
  });

  test("a task in one is checked by its box, and copying takes the raw lines", async () => {
    const note = "前\n> [!todo] 要做\n> - [ ] 買豆子";
    const view = mount(note);
    await placeCaret(view, 0, 0);
    const line = lineAt(view, 2).getBoundingClientRect();
    await mouse.click(line.left + 2 * INDENT - 8 - 5, line.top + line.height / 2);
    await view.settled();
    expect(view.text()).toBe(note.replace("[ ]", "[x]"));
    await withClipboard(async () => {
      view.select({ anchor: { line: 1, column: 0 }, focus: { line: 2, column: 11 } });
      await view.settled();
      await userEvent.copy();
      await placeCaret(view, 0, 1);
      await userEvent.paste();
      await view.settled();
    });
    expect(view.text()).toBe("前> [!todo] 要做\n> - [x] 買豆子\n> [!todo] 要做\n> - [x] 買豆子");
  });

  test.runIf(inChromium)(
    "composing in a title and under it ends as typed, like in a quote",
    async () => {
      const view = mount("> [!info] 標題\n> 內容");
      for (const [line, column] of [
        [0, 12],
        [1, 2],
      ] as const) {
        await placeCaret(view, line, column);
        await cdp().send("Input.imeSetComposition", {
          text: "ㄗ",
          selectionStart: 1,
          selectionEnd: 1,
        });
        expect(snapshotOf(view).composing).toBe(true);
        await cdp().send("Input.insertText", { text: "字" });
        await view.settled();
      }
      expect(view.text()).toBe("> [!info] 標題字\n> 字內容");
    },
  );
});
