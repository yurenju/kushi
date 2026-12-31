// Two editors on one text, as the same note is in two panes (窗格).
import { afterEach, describe, expect, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { caret, createNoteContent } from "@kushi/core/editor/core/index.ts";
import type { EditorOptions, EditorView } from "./index.ts";
import { snapshotOf } from "./snapshot.ts";
import {
  charBox,
  inChromium,
  lineAt,
  lineElements,
  mountForTest,
  placeCaret,
  unmountAll,
} from "./testing.ts";

afterEach(unmountAll);

/** Two editors on `text`, side by side; the last one has the focus. */
const mountTwo = (text: string) => {
  const content = createNoteContent(text);
  return { content, left: mountForTest(content), right: mountForTest(content) };
};

/** An editor on `content` in a box of its own that scrolls, 200px high. */
const mountScrolling = (
  content: ReturnType<typeof createNoteContent>,
  options: EditorOptions = {},
) => {
  const box: { current?: HTMLElement } = {};
  const typingArea: EditorOptions["typingArea"] = {
    scroller: () => box.current,
    now: () => {
      const rect = box.current?.getBoundingClientRect();
      return rect && { top: rect.top, bottom: rect.bottom };
    },
    followsPress: () => false,
    onChange: () => () => {},
  };
  const view = mountForTest(content, { typingArea, ...options });
  const host = view.element.closest<HTMLElement>("body > div") ?? panic("no host");
  host.style.cssText += "; block-size: 200px; inline-size: 300px; overflow: auto";
  box.current = host;
  return { view, host };
};

const lineTexts = (view: EditorView): string[] => snapshotOf(view).lines.map(({ text }) => text);

const compose = (text: string) =>
  cdp().send("Input.imeSetComposition", {
    text,
    selectionStart: text.length,
    selectionEnd: text.length,
  });
const commit = (text: string) => cdp().send("Input.insertText", { text });

test("what is typed in one is in the other at once, whose caret stays with its text", async () => {
  const { left, right } = mountTwo("第一行\n第二行");
  await placeCaret(right, 1, 2);
  await placeCaret(left, 0, 3);
  await userEvent.keyboard("新{Enter}多一行");
  expect(lineTexts(right)).toEqual(["第一行新", "多一行", "第二行"]);
  expect(right.state().selection).toEqual(caret(2, 2));
  // The focus is where it was, and so are the keys.
  expect(document.activeElement).toBe(left.element);
  expect(left.state().selection).toEqual(caret(1, 3));
});

test("one never typed in shows no source as the other is typed in", async () => {
  const { left, right } = mountTwo("# 標題\n\n內文");
  // Focused as it was mounted; a view just opened beside is not.
  const content = right.content;
  right.destroy();
  left.focus();
  const host = document.createElement("div");
  document.body.append(host);
  const { mountEditor } = await import("./index.ts");
  const fresh = mountEditor(host, content);
  await placeCaret(left, 2, 2);
  await userEvent.keyboard("字");
  expect(fresh.text()).toBe("# 標題\n\n內文字");
  expect(fresh.showsSelectionSource()).toBe(false);
  fresh.destroy();
});

test("undo and redo go through what was done in both, moving the caret only where they are asked for", async () => {
  const { left, right } = mountTwo("左\n右");
  await placeCaret(left, 0, 1);
  await userEvent.keyboard("一");
  await placeCaret(right, 1, 1);
  await userEvent.keyboard("二");
  await placeCaret(left, 0, 2);
  await userEvent.keyboard("三");
  expect(left.text()).toBe("左一三\n右二");

  await placeCaret(right, 1, 0);
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  expect(right.text()).toBe("左一\n右二");
  expect(right.state().selection).toEqual(caret(0, 2));
  await placeCaret(left, 0, 0);
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  expect(left.text()).toBe("左一\n右");
  expect(right.state().selection).toEqual(caret(0, 2));
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
  expect(lineTexts(right)).toEqual(["左", "右"]);
  await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
  expect(lineTexts(right)).toEqual(["左一", "右"]);
});

test("callouts are folded in one and not in the other, whatever is typed above", async () => {
  const { left, right } = mountTwo("前\n> [!note]+ 標題\n> 內容");
  const chevron =
    lineAt(left, 1).parentElement?.querySelector(":scope > button") ?? panic("no chevron");
  await userEvent.click(chevron);
  await placeCaret(right, 0, 1);
  await userEvent.keyboard("{Enter}多");
  expect(lineAt(left, 3).checkVisibility()).toBe(false);
  expect(lineAt(right, 3).checkVisibility()).toBe(true);
});

const PARAGRAPHS = Array.from({ length: 40 }, (_, line) => `第${line}段${"的內容".repeat(12)}`);

test("what is in sight stays there as lines above it come and go in the other", async () => {
  const content = createNoteContent(PARAGRAPHS.join("\n"));
  const right = mountScrolling(content);
  const left = mountForTest(content);
  await placeCaret(left, 2, 3);
  right.host.scrollTop = 700;
  const line = lineElements(right.view).findIndex(
    (element) => element.getBoundingClientRect().top > right.host.getBoundingClientRect().top,
  );
  const top = () => charBox(right.view, line, 0).top;
  const before = top();
  await userEvent.keyboard("{Enter}一{Enter}二{Enter}三");
  expect(charBox(right.view, line + 3, 0).top).toBeCloseTo(before, 0);
  await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}".repeat(6));
  expect(content.text()).toBe(PARAGRAPHS.join("\n"));
  expect(top()).toBeCloseTo(before, 0);
});

test("the rows of a long line in sight stay there as its start gets longer in the other", async () => {
  const content = createNoteContent(`${"很長的一段。".repeat(200)}\n後面`);
  const right = mountScrolling(content);
  const left = mountForTest(content);
  await placeCaret(left, 0, 0);
  right.host.scrollTop = 1000;
  const { column } = right.view.place()?.position ?? panic("at the start");
  expect(column).toBeGreaterThan(0);
  const before = charBox(right.view, 0, column).top;
  await userEvent.keyboard("加".repeat(90));
  expect(charBox(right.view, 0, column + 90).top).toBeCloseTo(before, 0);
});

test("one opened from another begins at what that has at the top", () => {
  const content = createNoteContent(PARAGRAPHS.join("\n"));
  const left = mountScrolling(content);
  left.host.scrollTop = 900;
  const place = left.view.place() ?? panic("at the start");
  const right = mountScrolling(content);
  right.host.style.inlineSize = "200px";
  right.view.showPlace(place);
  const { line, column } = place.position;
  const below = charBox(right.view, line, column).top - right.host.getBoundingClientRect().top;
  const there = charBox(left.view, line, column).top - left.host.getBoundingClientRect().top;
  expect(below).toBeCloseTo(there, 0);
  left.host.scrollTop = 0;
  expect(left.view.place()).toBeUndefined();
});

describe("with headings folded", () => {
  /** Ten long sections, each of a heading and 30 lines: line 31 × n is a heading. */
  const sections = () =>
    createNoteContent(
      Array.from({ length: 10 }, (_, index) =>
        [`# 第 ${index} 節`, ...Array.from({ length: 30 }, () => "一行")].join("\n"),
      ).join("\n"),
    );
  const fold = async (view: EditorView, line: number) => {
    lineAt(view, line).querySelector("button")?.click();
    await view.settled();
  };
  const below = (view: EditorView, host: HTMLElement, line: number) =>
    lineAt(view, line).getBoundingClientRect().top - host.getBoundingClientRect().top;

  test("the place at the top is the one in sight, whatever is hidden below it", async () => {
    const { view, host } = mountScrolling(sections(), { foldsSections: true });
    host.style.marginBlockStart = "20px";
    for (let index = 2; index < 10; index += 1) await fold(view, 31 * index);
    host.scrollTop += below(view, host, 40) + 3;
    expect(view.place()?.position).toEqual({ line: 40, column: 0 });
    expect(view.place()?.below).toBeCloseTo(-3, 0);
  });

  test("so it is after folded code and callouts, whose lines are nowhere", async () => {
    const text = [
      "# 一",
      "```",
      ...Array.from({ length: 30 }, () => "碼"),
      "```",
      "# 二",
      ...Array.from({ length: 12 }, () => "一行"),
      "> [!info]- 三",
      ...Array.from({ length: 60 }, () => "> 一行"),
      "",
      ...Array.from({ length: 30 }, () => "一行"),
    ].join("\n");
    const { view, host } = mountScrolling(createNoteContent(text), { foldsSections: true });
    host.style.marginBlockStart = "20px";
    await fold(view, 0);
    host.scrollTop += below(view, host, 40) + 3;
    expect(view.place()?.position).toEqual({ line: 40, column: 0 });
  });

  test("folding all of them leaves the section being read at the top, and unfolding all leaves it there", async () => {
    const { view, host } = mountScrolling(sections(), { foldsSections: true });
    host.style.marginBlockStart = "20px";
    host.style.blockSize = "60px";
    host.scrollTop += below(view, host, 31 * 3 + 10);
    view.folding()?.foldAll?.();
    await view.settled();
    expect(below(view, host, 31 * 3)).toBeCloseTo(0, 0);
    view.folding()?.unfoldAll?.();
    await view.settled();
    expect(below(view, host, 31 * 3)).toBeCloseTo(0, 0);
  });
});

describe.runIf(inChromium)("while composing in one", () => {
  test("the other has the word only once it is picked", async () => {
    const { left, right } = mountTwo("我想\n下一行");
    await placeCaret(left, 0, 2);
    await compose("ㄓㄨˋ");
    await compose("注音");
    expect(lineTexts(right)[0]).toBe("我想");
    await commit("注音");
    await left.settled();
    expect(lineTexts(right)[0]).toBe("我想注音");
    expect(right.text()).toBe("我想注音\n下一行");
  });

  test("a change from outside waits, and nothing composed is lost or there twice", async () => {
    const { content, left, right } = mountTwo("我想\n[[舊]]");
    await placeCaret(left, 0, 2);
    await compose("ㄓㄨˋ");
    content.replace(() => [{ line: 1, from: 2, to: 3, text: "新的" }]);
    expect(lineTexts(right)).toEqual(["我想", "[[舊]]"]);
    await compose("注音");
    await commit("注音");
    await left.settled();
    expect(lineTexts(left)).toEqual(["我想注音", "[[新的]]"]);
    expect(lineTexts(right)).toEqual(["我想注音", "[[新的]]"]);
  });

  test("a box checked in the other waits for it, and is then the one pressed", async () => {
    const { left, right } = mountTwo("我想\n- [ ] 甲\n- [ ] 乙");
    await placeCaret(left, 0, 2);
    await compose("ㄓㄨˋ");
    // As a press that leaves the focus where it is, on platforms that go on composing then.
    const box = lineAt(right, 2).firstElementChild ?? panic("no box");
    box.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    expect(right.text()).toBe("我想\n- [ ] 甲\n- [ ] 乙");
    await commit("注");
    await left.settled();
    expect(lineTexts(left)).toEqual(["我想注", "- [ ] 甲", "- [x] 乙"]);
  });

  test("the focus going to the other ends it, its text kept, and typing goes on there", async () => {
    const { left, right } = mountTwo("我想\n下一行");
    await placeCaret(left, 0, 2);
    await compose("注");
    await userEvent.click(lineAt(right, 1));
    await userEvent.keyboard("{End}字");
    expect(right.text()).toBe("我想注\n下一行字");
    expect(lineTexts(left)).toEqual(["我想注", "下一行字"]);
  });
});
