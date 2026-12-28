// The editor on a plane drawn larger or smaller by a transform, as a card of a
// canvas (白板) is: the browser's own caret, clicks and keys go by the
// transform; these are about what Kushi draws and places beside them.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { caret } from "@kushi/core/editor/core/index.ts";
import { CARET_CLASS } from "./caret.ts";
import { LINK_SUGGESTIONS_CLASS } from "./link-suggestions.ts";
import { snapshotOf } from "./snapshot.ts";
import {
  charBox,
  fakeVault,
  inChromium,
  lineAt,
  mountForTest,
  mouse,
  placeCaret,
  unmountAll,
} from "./testing.ts";

afterEach(unmountAll);

const TEXT =
  "第一段放一些中文和 English words 在一起，長到一定會換行，看看位置是不是一樣。\n\n- 清單第一項，也寫長一點讓它換到下一行去\n\n最後一段 abc def";

/** An editor 320 pixels across, drawn `scale` times as large. */
const mountScaled = async (scale: number, text = TEXT) => {
  const view = mountForTest(text, {
    linkFiles: fakeVault({ "札記/茶.md": new Uint8Array(), "札記/茶點.md": new Uint8Array() })
      .linkFiles,
    plane: { scale: () => scale, reveal: () => {} },
  });
  const host = view.element.parentElement?.parentElement ?? panic("the editor has no host");
  Object.assign(host.style, {
    position: "absolute",
    inlineSize: "320px",
    transformOrigin: "0 0",
    transform: `translate(37.4px, 21.7px) scale(${scale})`,
  });
  await view.settled();
  return view;
};

const caretBox = () => {
  const drawn = document.querySelector<HTMLElement>(`.${CARET_CLASS}`) ?? panic("no caret drawn");
  expect(drawn.hidden).toBe(false);
  return drawn.getBoundingClientRect();
};
const listBox = () =>
  (
    document.querySelector(`.${LINK_SUGGESTIONS_CLASS}`) ?? panic("no list")
  ).getBoundingClientRect();

describe.each([0.5, 1, 1.5])("drawn %s times as large", (scale) => {
  test.each([
    [0, 3],
    [0, 40],
    [2, 9],
    [4, 6],
  ])("the caret is before the character it is at, line %i column %i", async (line, column) => {
    const view = await mountScaled(scale);
    await placeCaret(view, line, column);
    const box = charBox(view, line, column);
    expect(caretBox().left).toBeCloseTo(box.left, 0);
    expect(caretBox().top).toBeCloseTo(box.top, 0);
    expect(caretBox().height).toBeCloseTo(box.height, 0);
  });

  test("↑ and ↓ keep to a table's column", async () => {
    const view = await mountScaled(
      scale,
      "前\n| 名稱 | 說明 |\n|---|---|\n| 一 | 二三四五 |\n| 五 | 六七八九 |",
    );
    await placeCaret(view, 3, 8);
    await userEvent.keyboard("{ArrowDown}");
    await view.settled();
    expect(view.state().selection.focus).toEqual({ line: 4, column: 8 });
    expect(caretBox().left).toBeCloseTo(charBox(view, 4, 8).left, 0);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    await view.settled();
    expect(view.state().selection.focus.line).toBe(0);
  });

  // Latin text: the font that stands in for Chinese may be taller than the
  // editor's own, which an empty line goes by.
  test("on an empty item too it is as high as the text and in its middle", async () => {
    const view = await mountScaled(scale, "- x\n- ");
    await placeCaret(view, 0, 2);
    const beside = caretBox();
    const lines =
      lineAt(view, 1).getBoundingClientRect().top - lineAt(view, 0).getBoundingClientRect().top;
    await placeCaret(view, 1, 2);
    expect(caretBox().left).toBeCloseTo(beside.left, 0);
    // Firefox measures a font in whole pixels of the editor's own.
    const pixel = Math.max(1, scale);
    expect(Math.abs(caretBox().height - beside.height)).toBeLessThanOrEqual(pixel);
    expect(Math.abs(caretBox().top - beside.top - lines)).toBeLessThanOrEqual(pixel);
  });

  test("a click puts it there, a drag selects, and the arrows go down and up a row", async () => {
    const view = await mountScaled(scale);
    const from = charBox(view, 0, 3);
    const middle = from.top + from.height / 2;
    await mouse.click(from.left + 1, middle);
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 3));
    await userEvent.keyboard("{ArrowDown}");
    await view.settled();
    expect(caretBox().top).toBeGreaterThan(from.bottom - 2);
    expect(Math.abs(caretBox().left - from.left)).toBeLessThan(10 * scale);
    await userEvent.keyboard("{ArrowUp}");
    await view.settled();
    expect(view.state().selection).toEqual(caret(0, 3));
    const to = charBox(view, 4, 2);
    await mouse.drag({ x: from.left + 1, y: middle }, { x: to.left + 1, y: to.top + 5 });
    await view.settled();
    expect(view.state().selection).toEqual({
      anchor: { line: 0, column: 3 },
      focus: { line: 4, column: 2 },
    });
  });

  test("the link suggestions are right under the [[, in their own size", async () => {
    const view = await mountScaled(scale);
    await placeCaret(view, 4, 5);
    await userEvent.keyboard("[[[[茶");
    await view.settled();
    expect(snapshotOf(view).linkSuggestions).toMatchObject({ open: true, candidates: [{}, {}] });
    const brackets = charBox(view, 4, 5);
    const row = lineAt(view, 4).getBoundingClientRect();
    expect(listBox().left).toBeCloseTo(brackets.left, 0);
    // 4 pixels of its margin, whatever the scale.
    expect(Math.abs(listBox().top - row.bottom - 4)).toBeLessThan(2);
    expect(listBox().height).toBeGreaterThan(50);
  });

  test("they follow it when the plane moves", async () => {
    const view = await mountScaled(scale);
    await placeCaret(view, 4, 5);
    await userEvent.keyboard("[[[[茶");
    await view.settled();
    const before = listBox();
    const host = view.element.parentElement?.parentElement ?? panic("the editor has no host");
    host.style.translate = "30px 20px";
    view.moved();
    expect(listBox().left).toBeCloseTo(before.left + 30, 0);
    expect(listBox().top).toBeCloseTo(before.top + 20, 0);
  });

  test.runIf(inChromium)(
    "what an IME composes, and the browser's caret in it, is there",
    async () => {
      const view = await mountScaled(scale);
      await placeCaret(view, 0, 3);
      const at = charBox(view, 0, 3);
      await cdp().send("Input.imeSetComposition", {
        text: "ㄓㄨ",
        selectionStart: 2,
        selectionEnd: 2,
      });
      await expect.poll(() => lineAt(view, 0).textContent).toContain("ㄓㄨ");
      const composed = charBox(view, 0, 3);
      expect(composed.left).toBeCloseTo(at.left, 0);
      expect(composed.top).toBeCloseTo(at.top, 0);
      // The browser places the candidates by its own caret, which the drawn one follows.
      const own = document.getSelection()?.getRangeAt(0).getClientRects()[0] ?? panic("no caret");
      expect(own.left).toBeCloseTo(charBox(view, 0, 5).left, 0);
      await expect.poll(() => Math.abs(caretBox().left - own.left)).toBeLessThan(1);
      expect(caretBox().height).toBeCloseTo(own.height, 0);
      await cdp().send("Input.insertText", { text: "注" });
      await view.settled();
      expect(view.text().startsWith("第一段注放")).toBe(true);
    },
  );
});
