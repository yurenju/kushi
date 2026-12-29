// A symbol typed over selected text goes on both sides of it (wrapping.test.ts
// in packages/core has the rules); these are about how it gets there, from a
// keyboard and from an input method.
import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { caret, createNoteContent, type Selection } from "@kushi/core/editor/core/index.ts";
import { HELD_HIGHLIGHT, PREVIEW_CLASS } from "./held-selection.ts";
import type { EditorView } from "./index.ts";
import { LINK_SUGGESTIONS_CLASS } from "./link-suggestions.ts";
import { snapshotOf } from "./snapshot.ts";
import { charBox, inChromium, lineAt, mountForTest, placeCaret, unmountAll } from "./testing.ts";

afterEach(unmountAll);

const range = (line: number, from: number, to: number): Selection => ({
  anchor: { line, column: from },
  focus: { line, column: to },
});

/** An editor on `text`, `selection` of it selected. */
const mountSelected = async (
  text: string | ReturnType<typeof createNoteContent>,
  selection: Selection,
): Promise<EditorView> => {
  const view = mountForTest(text);
  view.select(selection);
  await view.settled();
  return view;
};

const lineTexts = (view: EditorView): string[] => snapshotOf(view).lines.map(({ text }) => text);
const undoKeys = "{ControlOrMeta>}z{/ControlOrMeta}";

describe("typed with a keyboard", () => {
  test.each([
    ["*", "*測試*", "**測試**"],
    ["~", "~測試~", "~~測試~~"],
    // The keyboard command's own way to write a [.
    ["[[", "[測試]", "[[測試]]"],
    ["=", "=測試=", "==測試=="],
    ["`", "`測試`", "``測試``"],
  ])("%s wraps the selected text, once and then twice", async (key, once, twice) => {
    const view = await mountSelected("前測試後", range(0, 1, 3));
    await userEvent.keyboard(key);
    await view.settled();
    expect(view.text()).toBe(`前${once}後`);
    expect(view.state().selection).toEqual(range(0, 2, 4));
    expect(document.getSelection()?.toString()).toBe("測試");
    await userEvent.keyboard(key);
    await view.settled();
    expect(view.text()).toBe(`前${twice}後`);
    expect(view.state().selection).toEqual(range(0, 3, 5));
    expect(document.querySelector(`.${LINK_SUGGESTIONS_CLASS}`)?.checkVisibility()).not.toBe(true);

    await userEvent.keyboard(undoKeys);
    expect(view.text()).toBe(`前${once}後`);
    await userEvent.keyboard(undoKeys);
    await view.settled();
    expect(view.text()).toBe("前測試後");
    expect(view.state().selection).toEqual(range(0, 1, 3));
  });

  test("any other character replaces it, and with nothing selected the symbol is typed", async () => {
    const view = await mountSelected("前測試後", range(0, 1, 3));
    await userEvent.keyboard("(");
    await view.settled();
    expect(view.text()).toBe("前(後");
    await userEvent.keyboard("*[[");
    await view.settled();
    expect(view.text()).toBe("前(*[後");
  });

  test("list items are each struck through, and another view of the note follows", async () => {
    const content = createNoteContent("- 一\n- [ ] 二");
    const other = mountForTest(content);
    const view = await mountSelected(content, {
      anchor: { line: 0, column: 2 },
      focus: { line: 1, column: 7 },
    });
    await userEvent.keyboard("~~");
    await view.settled();
    expect(lineTexts(view)).toEqual(["- ~~一~~", "- [ ] ~~二~~"]);
    expect(lineTexts(other)).toEqual(["- ~~一~~", "- [ ] ~~二~~"]);
  });

  test("in one cell of a table it wraps, across two it replaces", async () => {
    const view = await mountSelected("| a | b |\n|---|---|\n| 一二 | 三 |", range(2, 2, 4));
    await userEvent.keyboard("**");
    await view.settled();
    expect(lineTexts(view)[2]).toBe("| **一二** | 三 |");
    expect(view.state().selection).toEqual(range(2, 4, 6));
    view.select(range(2, 4, 12));
    await userEvent.keyboard("*");
    await view.settled();
    expect(lineTexts(view)[2]).toBe("| *** |  |");
  });
});

/** The key at `code` as it reaches the page while an input method takes it. */
const imeKey = (type: "rawKeyDown" | "keyUp", code: string, shift = false) =>
  cdp().send("Input.dispatchKeyEvent", {
    type,
    key: "Process",
    code,
    windowsVirtualKeyCode: 229,
    nativeVirtualKeyCode: 229,
    modifiers: shift ? 8 : 0,
  });
const compose = (text: string) =>
  cdp().send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });

/** Presses a key with which the input method composes `text` so far. */
const press = async (code: string, text: string, shift = false) => {
  await imeKey("rawKeyDown", code, shift);
  await compose(text);
  await imeKey("keyUp", code, shift);
};
/** Presses `code`, which ends the composition with `text`. */
const end = async (code: "Enter" | "Escape", text: string) => {
  await imeKey("rawKeyDown", code);
  if (text === "") await compose("");
  else await cdp().send("Input.insertText", { text });
  await imeKey("keyUp", code);
};

/** What is drawn after the text that is held while a symbol is composed. */
const preview = (): string | undefined => {
  const element = document.querySelector(`.${PREVIEW_CLASS}`);
  return element === null
    ? undefined
    : getComputedStyle(element, "::after").content.replaceAll(/^"|"$/g, "");
};
/** The text drawn as selected while the caret is composing before it. */
const heldText = (): string =>
  [...(CSS.highlights.get(HELD_HIGHLIGHT) ?? [])]
    .map((held) => (held instanceof Range ? held.toString() : panic("not a live range")))
    .join("");

describe.runIf(inChromium)("composed with an input method", () => {
  test.each([
    { code: "BracketLeft", shift: false, typed: "「", close: "」", open: "「", after: "」" },
    { code: "BracketLeft", shift: true, typed: "『", close: "』", open: "[", after: "]" },
    { code: "Digit8", shift: true, typed: "＊", close: "＊", open: "*", after: "*" },
    { code: "Backquote", shift: true, typed: "～", close: "～", open: "~", after: "~" },
    { code: "Equal", shift: false, typed: "＝", close: "＝", open: "=", after: "=" },
    { code: "Backquote", shift: false, typed: "｀", close: "｀", open: "`", after: "`" },
  ])(
    "$typed goes before the text, which stays, its pair drawn after it",
    async ({ code, shift, typed, close, open, after }) => {
      const view = await mountSelected("測試測試", range(0, 1, 3));
      await press(code, typed, shift);
      expect(lineAt(view, 0).textContent).toBe(`測${typed}試測試`);
      expect(preview()).toBe(close);
      expect(heldText()).toBe("試測");
      expect(view.text()).toBe("測試測試");

      await press(code, typed + typed, shift);
      expect(preview()).toBe(close + close);
      expect(heldText()).toBe("試測");
      await end("Enter", typed + typed);
      await view.settled();
      expect(view.text()).toBe(`測${open}${open}試測${after}${after}試`);
      expect(view.state().selection).toEqual(range(0, 3, 5));
      expect(document.getSelection()?.toString()).toBe("試測");
      expect(preview()).toBeUndefined();
      expect(heldText()).toBe("");

      await userEvent.keyboard(undoKeys);
      await view.settled();
      expect(view.text()).toBe("測試測試");
      expect(view.state().selection).toEqual(range(0, 1, 3));
    },
  );

  test("picked twice it is the same as pressed twice at once", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    for (const _ of [1, 2]) {
      await press("BracketLeft", "『", true);
      await end("Enter", "『");
      await view.settled();
    }
    expect(view.text()).toBe("測[[試測]]試");
    await userEvent.keyboard(undoKeys);
    expect(view.text()).toBe("測[試測]試");
  });

  test.each([
    ["with a keydown", true],
    ["without one", false],
  ])("called off %s, the text and the selection are as they were", async (_, keydown) => {
    const selection = { anchor: { line: 0, column: 3 }, focus: { line: 0, column: 1 } };
    const view = await mountSelected("測試測試\n下", selection);
    if (keydown) await press("BracketLeft", "「");
    else await compose("「");
    await end("Escape", "");
    await view.settled();
    expect(lineTexts(view)).toEqual(["測試測試", "下"]);
    expect(view.text()).toBe("測試測試\n下");
    expect(view.state().selection).toEqual(selection);
    expect(document.getSelection()?.toString()).toBe("試測");
    expect(preview()).toBeUndefined();
    await userEvent.keyboard("*");
    await view.settled();
    expect(view.text()).toBe("測*試測*試\n下");
  });

  test("with something else typed after it, the pair goes and the text is replaced", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    await press("BracketLeft", "「");
    await press("Digit1", "「ㄅ");
    expect(preview()).toBe("none");
    expect(heldText()).toBe("試測");
    await end("Enter", "「不");
    await view.settled();
    expect(view.text()).toBe("測「不試");
    expect(view.state().selection).toEqual(caret(0, 3));
    await userEvent.keyboard(undoKeys);
    await view.settled();
    expect(view.text()).toBe("測試測試");
    expect(view.state().selection).toEqual(range(0, 1, 3));
  });

  test("a key taken for a symbol that types something else replaces the text", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    await press("Equal", "ㄦ");
    await end("Enter", "兒");
    await view.settled();
    expect(view.text()).toBe("測兒試");
    expect(view.state().selection).toEqual(caret(0, 2));
  });

  test("a key that composes nothing leaves the text selected", async () => {
    const view = await mountSelected("**粗**測試", range(0, 2, 6));
    const drawn = lineAt(view, 0).innerHTML;
    await imeKey("rawKeyDown", "Backquote");
    await imeKey("keyUp", "Backquote");
    await view.settled();
    expect(lineAt(view, 0).innerHTML).toBe(drawn);
    expect(view.state().selection).toEqual(range(0, 2, 6));
    expect(document.getSelection()?.toString()).toBe("粗**測");
    expect(heldText()).toBe("");
  });

  test("the focus leaving, or another selection, while the key is down leaves nothing behind", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    await imeKey("rawKeyDown", "BracketLeft");
    view.element.blur();
    await imeKey("keyUp", "BracketLeft");
    await view.settled();
    expect(view.state().selection).toEqual(range(0, 1, 3));
    view.element.focus();
    await view.settled();
    expect(document.getSelection()?.toString()).toBe("試測");

    await imeKey("rawKeyDown", "BracketLeft");
    view.select(range(0, 2, 4));
    expect(preview()).toBeUndefined();
    await compose("「");
    await end("Enter", "「");
    await view.settled();
    expect(view.text()).toBe("測試「測試」");
  });

  test("a symbol typed at once, with no composition, wraps the text too", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    await imeKey("rawKeyDown", "BracketLeft");
    await cdp().send("Input.insertText", { text: "「" });
    await imeKey("keyUp", "BracketLeft");
    await view.settled();
    expect(view.text()).toBe("測「試測」試");
    expect(view.state().selection).toEqual(range(0, 2, 4));
  });

  test.each(["「", "『『", "＝"])(
    "%s with no keydown heard of first still wraps",
    async (typed) => {
      const view = await mountSelected("測試測試", range(0, 1, 3));
      await compose(typed);
      await cdp().send("Input.insertText", { text: typed });
      await view.settled();
      const [open, close] =
        typed === "「" ? ["「", "」"] : typed === "＝" ? ["=", "="] : ["[[", "]]"];
      expect(view.text()).toBe(`測${open}試測${close}試`);
      expect(document.getSelection()?.toString()).toBe("試測");
    },
  );

  const LIST = "- 第一項\n\n- [ ] 第二項\n尾";
  const inList = { anchor: { line: 0, column: 2 }, focus: { line: 2, column: 8 } };

  test("over list items, the symbol is before the first and its pair after the last", async () => {
    const view = await mountSelected(LIST, inList);
    await press("Backquote", "～", true);
    expect(lineAt(view, 0).textContent).toBe("- ～第一項");
    expect(lineAt(view, 2).querySelector(`.${PREVIEW_CLASS}`)).not.toBeNull();
    expect(preview()).toBe("～");
    expect(heldText().replaceAll("\n", "")).toBe("第一項- [ ] 第二");
    await end("Escape", "");
    await view.settled();
    expect(view.text()).toBe(LIST);
    expect(view.state().selection).toEqual(inList);
  });

  test.each([
    ["with a keydown", true],
    ["without one", false],
  ])("over list items, %s, each is wrapped once it is picked", async (_, keydown) => {
    const view = await mountSelected(LIST, inList);
    if (keydown) await press("Backquote", "～", true);
    await compose("～～");
    await cdp().send("Input.insertText", { text: "～～" });
    await view.settled();
    expect(lineTexts(view)).toEqual(["- ~~第一項~~", "", "- [ ] ~~第二~~項", "尾"]);
    expect(view.state().selection).toEqual({
      anchor: { line: 0, column: 4 },
      focus: { line: 2, column: 10 },
    });
    await userEvent.keyboard(undoKeys);
    await view.settled();
    expect(view.text()).toBe(LIST);
    expect(view.state().selection).toEqual(inList);
  });

  test.each([
    { where: "a whole line", text: "上\n測試\n下", line: 1, from: 0, to: 2, after: "「測試」" },
    { where: "a line's start", text: "測試後", line: 0, from: 0, to: 2, after: "「測試」後" },
    { where: "a line's end", text: "前測試", line: 0, from: 1, to: 3, after: "前「測試」" },
    {
      where: "spaces at the ends",
      text: "前 測 後",
      line: 0,
      from: 1,
      to: 4,
      after: "前 「測」 後",
    },
    { where: "bold text", text: "**粗體**", line: 0, from: 0, to: 6, after: "「**粗體**」" },
    { where: "part of a link", text: "[[甲乙]]", line: 0, from: 3, to: 4, after: "[[甲「乙」]]" },
    { where: "a heading", text: "# 標題", line: 0, from: 0, to: 4, after: "# 「標題」" },
    { where: "a task", text: "- [ ] 事", line: 0, from: 0, to: 7, after: "- [ ] 「事」" },
    {
      where: "a cell",
      text: "| a | b |\n|---|---|\n| 甲 | 乙 |",
      line: 2,
      from: 2,
      to: 3,
      after: "| 「甲」 | 乙 |",
    },
    {
      where: "a cell's part",
      text: "| a | b |\n|---|---|\n| 甲 | 乙丙 |",
      line: 2,
      from: 7,
      to: 8,
      after: "| 甲 | 乙「丙」 |",
    },
  ])("works on $where, with a keydown or not", async ({ text, line, from, to, after }) => {
    const inside = /(?<=「).*(?=」)/.exec(after)?.[0];
    const view = await mountSelected(text, range(line, from, to));
    await press("BracketLeft", "「");
    expect(preview()).toBe("」");
    expect(heldText()).toBe(inside);
    await end("Enter", "「");
    await view.settled();
    expect(lineTexts(view)[line]).toBe(after);
    expect(document.getSelection()?.toString()).toBe(inside);

    const unheard = await mountSelected(text, range(line, from, to));
    await compose("「");
    await cdp().send("Input.insertText", { text: "「" });
    await unheard.settled();
    expect(lineTexts(unheard)[line]).toBe(after);
    expect(document.getSelection()?.toString()).toBe(inside);
  });

  test("in a code block it replaces the text, as it did", async () => {
    const view = await mountSelected("```\n測試\n```", range(1, 0, 2));
    await press("BracketLeft", "「");
    expect(preview()).toBeUndefined();
    await end("Enter", "「");
    await view.settled();
    expect(view.text()).toBe("```\n「\n```");
  });

  test("the focus leaving picks what is composed", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    await press("BracketLeft", "「");
    view.endComposition();
    await view.settled();
    expect(view.text()).toBe("測「試測」試");
    expect(preview()).toBeUndefined();
    expect(heldText()).toBe("");
  });

  test("another view of the note has it once it is picked", async () => {
    const content = createNoteContent("測試測試\n下");
    const other = mountForTest(content);
    await placeCaret(other, 0, 4);
    const view = await mountSelected(content, range(0, 1, 3));
    await press("Digit8", "＊", true);
    expect(lineTexts(other)[0]).toBe("測試測試");
    await end("Enter", "＊");
    await view.settled();
    expect(lineTexts(other)[0]).toBe("測*試測*試");
    expect(other.state().selection).toEqual(caret(0, 6));
  });

  test("a change made in another view while the key is down leaves nothing behind", async () => {
    const content = createNoteContent("測試測試\n下");
    mountForTest(content);
    const view = await mountSelected(content, range(0, 1, 3));
    await imeKey("rawKeyDown", "BracketLeft");
    expect(preview()).toBe("none");
    content.replace(() => [{ line: 0, from: 0, to: 1, text: "新的" }]);
    await imeKey("keyUp", "BracketLeft");
    await view.settled();
    expect(view.text()).toBe("新的試測試\n下");
    expect(preview()).toBeUndefined();
    expect(document.getSelection()?.toString()).toBe("試測");
  });

  test("the text moves only to make room for the symbols", async () => {
    const view = await mountSelected("測試測試", range(0, 1, 3));
    const before = charBox(view, 0, 1);
    await press("BracketLeft", "「");
    const symbol = charBox(view, 0, 1);
    expect(symbol.left).toBeCloseTo(before.left, 0);
    expect(charBox(view, 0, 2).left).toBeCloseTo(symbol.right, 0);
    const room = charBox(view, 0, 4).left - charBox(view, 0, 3).right;
    expect(room).toBeCloseTo(symbol.width, 0);
    await end("Enter", "「");
  });
});
