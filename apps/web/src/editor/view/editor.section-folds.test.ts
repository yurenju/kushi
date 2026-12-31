import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import type { EditorOptions } from "./editor.ts";
import type { EditorView } from "./index.ts";
import {
  charBox,
  inChromium,
  lineAt,
  mountForTest,
  mouse,
  placeCaret,
  unmountAll,
  withClipboard,
} from "./testing.ts";
import { snapshotOf } from "./snapshot.ts";

afterEach(unmountAll);

/** Mounts an editor with a page's margin beside the text, where the toggles are. */
const mount = (note: Parameters<typeof mountForTest>[0], options: EditorOptions = {}) => {
  const view = mountForTest(note, { foldsSections: true, ...options });
  const host = view.element.parentElement?.parentElement ?? panic("no host");
  host.style.paddingInline = "48px";
  host.style.setProperty("--space-5", "24px");
  host.style.setProperty("--ink-dim", "rgb(1, 2, 3)");
  return view;
};

/** Lines: 0 前, 1 the heading that folds lines 2 to 4, 5 the one after. */
const NOTE = "前\n## 標題\n內容\n\n更多\n## 後面\n結尾";

const foldsOf = (view: EditorView) => snapshotOf(view).lines.map(({ fold }) => fold);
/** The lines that are folded, and those that are hidden. */
const foldedIn = (view: EditorView) =>
  foldsOf(view).flatMap((fold, line) => (fold === "folded" ? [line] : []));
const hiddenIn = (view: EditorView) =>
  snapshotOf(view).lines.flatMap(({ hidden }, line) => (hidden === true ? [line] : []));
const caretOf = (view: EditorView) => view.state().selection.focus;

const toggleOf = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).querySelector<HTMLElement>(":scope > button") ??
  panic(`line ${line} has no toggle`);
const moreOf = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).querySelector<HTMLElement>(":scope > .kushi-fold-more") ??
  panic(`line ${line} has no ⋯`);

/** Presses the toggle of `line`, after leaving its start, where its raw `#`s would be there instead. */
const press = async (view: EditorView, line: number) => {
  const { focus } = view.state().selection;
  if (focus.line === line && focus.column < 3) await placeCaret(view, line, 3);
  await userEvent.click(toggleOf(view, line));
  await view.settled();
};

const keys = async (view: EditorView, text: string) => {
  await userEvent.keyboard(text);
  await view.settled();
};

const opacityOf = (element: HTMLElement) => getComputedStyle(element).opacity;

/** `NOTE`, or another text, with the heading on line 1 folded and the caret on line 0. */
const folded = async (text = NOTE) => {
  const view = mount(text);
  await placeCaret(view, 0, 0);
  await press(view, 1);
  expect(foldedIn(view)).toEqual([1]);
  return view;
};

describe("folding a heading", () => {
  test("hides what is under it, up to the next as high; one with nothing under it has no toggle", async () => {
    const view = mount(
      "# 一\n字\n## 二\n![[a.png]]\n```\n# 碼\n```\n> [!info]\n> 內\n# 空\n\n# 末\n> # 引\n字",
    );
    expect(foldsOf(view).flatMap((fold, line) => (fold === undefined ? [] : [line]))).toEqual([
      0, 2, 11,
    ]);
    await press(view, 2);
    expect(hiddenIn(view)).toEqual([3, 4, 5, 6, 7, 8]);
    await press(view, 0);
    expect(hiddenIn(view)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const next = lineAt(view, 9).getBoundingClientRect().top;
    expect(next).toBeCloseTo(lineAt(view, 0).getBoundingClientRect().bottom, 0);
    await press(view, 0);
    expect(foldedIn(view)).toEqual([2]);
    await press(view, 2);
    expect(hiddenIn(view)).toEqual([]);
  });

  test("only where asked for: a text without it has callouts that fold, and no headings", () => {
    const view = mountForTest("# 一\n字\n> [!info]- 二\n> 內");
    expect(foldsOf(view)).toEqual([undefined, undefined, "folded", undefined]);
    expect(lineAt(view, 0).querySelector("button")).toBeNull();
  });

  test("the toggle is named after the heading and tells whether it is unfolded", async () => {
    const view = mount("# 一個 **標題** 和 [連結](https://a.example)\n字");
    expect(toggleOf(view, 0).ariaLabel).toBe("一個 標題 和 連結");
    expect(toggleOf(view, 0).ariaExpanded).toBe("true");
    await press(view, 0);
    expect(toggleOf(view, 0).ariaExpanded).toBe("false");
    expect(moreOf(view, 0).ariaHidden).toBe("true");
  });

  test("it leaves the note, the undo steps, the caret and the focus as they are", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 1);
    await keys(view, "面");
    await press(view, 1);
    expect(foldedIn(view)).toEqual([1]);
    expect(caretOf(view)).toEqual({ line: 0, column: 2 });
    expect(document.activeElement).toBe(view.element);
    await keys(view, "{Control>}z{/Control}");
    expect(view.text()).toBe(NOTE);
    expect(foldedIn(view)).toEqual([1]);
  });

  test("a caret in what folds goes to the end of the heading", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 4, 1);
    await press(view, 1);
    expect(foldedIn(view)).toEqual([1]);
    expect(caretOf(view)).toEqual({ line: 1, column: 5 });
    await keys(view, "字");
    expect(view.text()).toBe(NOTE.replace("標題", "標題字"));
    expect(foldedIn(view)).toEqual([1]);
  });

  test("a heading with no text folds from inside without showing its #, to be pressed again", async () => {
    const view = mount("## \n字\n# 後");
    await placeCaret(view, 1, 1);
    const top = lineAt(view, 0).getBoundingClientRect();
    await press(view, 0);
    expect(caretOf(view)).toEqual({ line: 0, column: 3 });
    expect(snapshotOf(view).lines[0]?.showsSource).toBe(false);
    expect(lineAt(view, 0).getBoundingClientRect().height).toBe(top.height);
    await press(view, 0);
    expect(foldedIn(view)).toEqual([]);
    await press(view, 0);
    await keys(view, "字");
    expect(view.text()).toBe("## 字\n字\n# 後");
  });

  test("a key on the toggle folds and keeps the focus there", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 2, 1);
    const toggle = toggleOf(view, 1);
    toggle.focus();
    await keys(view, "{Enter}");
    expect(foldedIn(view)).toEqual([1]);
    expect(document.activeElement).toBe(toggle);
  });

  test("the ⋯ after a folded heading unfolds it, and is in no selection or copy", async () => {
    const view = await folded();
    await keys(view, "{Control>}a{/Control}");
    expect(document.getSelection()?.toString()).not.toContain("⋯");
    await withClipboard(async () => {
      await userEvent.copy();
      await placeCaret(view, 0, 0);
      await userEvent.paste();
      await view.settled();
    });
    expect(view.text()).toBe(NOTE + NOTE);
    await placeCaret(view, 0, 0);
    // The note above is another by now.
    const line = foldedIn(view).at(-1) ?? panic("nothing is folded");
    await userEvent.click(moreOf(view, line));
    await view.settled();
    expect(foldedIn(view)).not.toContain(line);
    expect(caretOf(view)).toEqual({ line: 0, column: 0 });
  });

  test("a click on the text of a folded heading places the caret", async () => {
    const view = await folded();
    const box = charBox(view, 1, 4);
    await mouse.click(box.left + 1, box.top + box.height / 2);
    await view.settled();
    expect(caretOf(view)).toEqual({ line: 1, column: 4 });
    expect(foldedIn(view)).toEqual([1]);
  });

  test("views of one note each have their own folds, and one opened from another starts with its", async () => {
    const view = await folded();
    const beside = mount(view.content, { folds: view.folds() });
    expect(foldedIn(beside)).toEqual([1]);
    await press(beside, 1);
    expect(foldedIn(beside)).toEqual([]);
    expect(foldedIn(view)).toEqual([1]);
  });

  test.runIf(inChromium)("pressing it during a composition ends that, then folds", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 1);
    await cdp().send("Input.imeSetComposition", { text: "ㄗ", selectionStart: 1, selectionEnd: 1 });
    await userEvent.click(toggleOf(view, 1));
    await expect.poll(() => foldedIn(view)).toEqual([1]);
    expect(view.composing()).toBe(false);
    expect(view.text()).toBe(NOTE.replace("前", "前ㄗ"));
  });
});

describe("where the toggle is, with a mouse", () => {
  test("left of the text, seen only while pointed at, focused, folded or with the caret", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 1);
    await mouse.move(5, 700);
    const toggle = toggleOf(view, 1);
    expect(opacityOf(toggle)).toBe("0");
    const line = lineAt(view, 1).getBoundingClientRect();
    await mouse.move(line.left + 5, line.bottom - 5);
    expect(opacityOf(toggle)).toBe("1");
    expect(toggle.getBoundingClientRect().right).toBeLessThanOrEqual(charBox(view, 1, 3).left);
    await press(view, 1);
    await mouse.move(5, 700);
    expect(opacityOf(toggle)).toBe("1");
  });

  test("a heading's is beside its level, apart from it and the text, seen together while the caret is on it too", async () => {
    const view = mount(NOTE);
    await mouse.move(5, 700);
    await placeCaret(view, 0, 1);
    const toggle = toggleOf(view, 1);
    const mark = lineAt(view, 1).querySelector(".kushi-heading-mark") ?? panic("no mark");
    const level = () => getComputedStyle(mark, "::before");
    expect([opacityOf(toggle), level().display]).toEqual(["0", "none"]);
    await placeCaret(view, 1, 4);
    expect([opacityOf(toggle), level().display]).toEqual(["1", "block"]);
    // The chevron's 14px, at the start of what is pressed; the level ends 8px before the text.
    const chevronEnd = toggle.getBoundingClientRect().left + 14;
    const levelEnd = mark.getBoundingClientRect().right - Number.parseFloat(level().paddingRight);
    expect(levelEnd - Number.parseFloat(level().width)).toBeGreaterThanOrEqual(chevronEnd - 3.5);
    expect(charBox(view, 1, 3).left - levelEnd).toBeCloseTo(8, 0);
    // A press on the level is one on the chevron.
    const { top, height } = toggle.getBoundingClientRect();
    await mouse.click(levelEnd - 4, top + height / 2);
    await view.settled();
    expect(foldedIn(view)).toEqual([1]);
    await placeCaret(view, 0, 1);
    await mouse.move(5, 700);
    expect([opacityOf(toggle), level().display]).toEqual(["1", "block"]);
  });

  test("not beside the raw #, and never where it moves the text", async () => {
    const view = mount(NOTE);
    const before = charBox(view, 1, 3);
    await placeCaret(view, 1, 0);
    const toggle = toggleOf(view, 1);
    expect(toggle.checkVisibility({ visibilityProperty: true })).toBe(false);
    await placeCaret(view, 0, 0);
    await press(view, 1);
    expect(charBox(view, 1, 3).left).toBe(before.left);
    expect(charBox(view, 1, 3).top).toBe(before.top);
  });
});

describe("the caret and what a heading hides", () => {
  test("↑ ↓ ← → and the longer moves skip it", async () => {
    for (const [from, key, to] of [
      [[1, 4], "{ArrowDown}", 5],
      [[5, 4], "{ArrowUp}", 1],
      [[1, 5], "{ArrowRight}", 5],
      [[1, 5], "{Control>}{ArrowRight}{/Control}", 5],
      [[1, 3], "{End}", 1],
      [[0, 0], "{Control>}{End}{/Control}", 6],
      [[1, 5], "{Shift>}{ArrowDown}{/Shift}", 5],
    ] as const) {
      const view = await folded();
      await placeCaret(view, from[0], from[1]);
      await keys(view, key);
      expect([key, caretOf(view).line, foldedIn(view)]).toEqual([key, to, [1]]);
    }
  });

  test("← from the line after goes to the heading's end; Ctrl+← passes too", async () => {
    const view = await folded();
    await placeCaret(view, 5, 0);
    await keys(view, "{ArrowLeft}");
    expect(caretOf(view)).toEqual({ line: 1, column: 5 });
    await placeCaret(view, 5, 0);
    await keys(view, "{Control>}{ArrowLeft}{/Control}");
    expect(caretOf(view).line).toBe(1);
    expect(foldedIn(view)).toEqual([1]);
  });

  test("moves into a heading that folds end where they do in one that does not", async () => {
    const places = async (text: string) => {
      const found: unknown[] = [];
      for (const [line, column, key] of [
        [0, 1, "{ArrowRight}"],
        [0, 1, "{Control>}{ArrowRight}{/Control}"],
        [0, 0, "{ArrowDown}"],
        [0, 0, "{Shift>}{ArrowDown}{/Shift}"],
        [1, 5, "{Home}"],
        [1, 3, "{End}"],
        [1, 3, "{ArrowLeft}"],
        [1, 5, "{Control>}{ArrowLeft}{/Control}"],
        [1, 5, "{ArrowRight}"],
        [2, 0, "{ArrowUp}"],
        [2, 0, "{ArrowLeft}"],
      ] as const) {
        const view = mount(text);
        await placeCaret(view, line, column);
        await keys(view, key);
        found.push([key, caretOf(view)]);
      }
      return found;
    };
    // Only what is right under it makes a heading fold.
    expect(await places("前\n## 標題\n內容")).toEqual(await places("前\n## 標題\n# 內"));
  });

  test("→ stays when nothing comes after it", async () => {
    const view = mount("## 標題\n內容");
    await placeCaret(view, 0, 5);
    await press(view, 0);
    await keys(view, "{ArrowRight}");
    expect(caretOf(view)).toEqual({ line: 0, column: 5 });
    expect(foldedIn(view)).toEqual([0]);
  });

  test("typing after End goes in the heading, before the ⋯", async () => {
    const view = await folded();
    await placeCaret(view, 1, 3);
    await keys(view, "{End}字");
    expect(view.text()).toBe(NOTE.replace("標題", "標題字"));
    expect(foldedIn(view)).toEqual([1]);
  });

  test("a caret put into it unfolds all that hides it, and undoing an edit in it does", async () => {
    const view = mount("# 外\n## 內\n字\n# 後");
    await placeCaret(view, 2, 1);
    await keys(view, "多");
    await press(view, 1);
    await press(view, 0);
    await placeCaret(view, 3, 3);
    expect(foldedIn(view)).toEqual([0, 1]);
    await keys(view, "{Control>}z{/Control}");
    expect(view.text()).toBe("# 外\n## 內\n字\n# 後");
    expect(foldedIn(view)).toEqual([]);
  });
});

describe("editing around what a heading hides", () => {
  test("a selection across it cuts it whole", async () => {
    const view = await folded();
    view.select({ anchor: { line: 0, column: 1 }, focus: { line: 5, column: 0 } });
    await view.settled();
    expect(foldedIn(view)).toEqual([1]);
    await withClipboard(async () => {
      await userEvent.cut();
      await view.settled();
      expect(view.text()).toBe("前## 後面\n結尾");
      await userEvent.paste();
      await view.settled();
    });
    expect(view.text()).toBe(NOTE);
  });

  test("Enter at the end of a folded heading unfolds it, then breaks the line", async () => {
    const view = await folded();
    await placeCaret(view, 1, 5);
    await keys(view, "{Enter}新");
    expect(view.text()).toBe(NOTE.replace("標題\n", "標題\n新\n"));
    expect(foldedIn(view)).toEqual([]);
  });

  test("deleting next to what it hides first shows it, and only then deletes", async () => {
    for (const [line, column, key] of [
      [1, 5, "{Delete}"],
      [1, 5, "{Control>}{Delete}{/Control}"],
      [5, 0, "{Backspace}"],
      [5, 0, "{Control>}{Backspace}{/Control}"],
    ] as const) {
      const view = await folded();
      await placeCaret(view, line, column);
      await keys(view, key);
      expect([key, view.text(), foldedIn(view)]).toEqual([key, NOTE, []]);
      await keys(view, key);
      expect(view.text()).not.toBe(NOTE);
    }
  });

  test("its text and its level change, and it stays folded, with what is under it then", async () => {
    const view = await folded("前\n## 標題\n內容\n### 小\n字\n## 後面\n結尾");
    await placeCaret(view, 1, 5);
    await keys(view, "字");
    expect(hiddenIn(view)).toEqual([2, 3, 4]);
    await placeCaret(view, 1, 0);
    await keys(view, "#");
    expect(hiddenIn(view)).toEqual([2]);
    await placeCaret(view, 1, 0);
    await keys(view, "{Delete}{Delete}");
    expect(view.text()).toContain("\n# 標題字\n");
    expect(hiddenIn(view)).toEqual([2, 3, 4, 5, 6]);
  });

  test("changes elsewhere, here or from outside, leave it folded", async () => {
    const view = await folded("前\n## 標題\n[[舊]]\n## 後面\n結尾");
    await placeCaret(view, 0, 1);
    await keys(view, "{Enter}新{Enter}");
    expect(foldedIn(view)).toEqual([3]);
    view.content.replace(() => [{ line: 4, from: 2, to: 3, text: "新名字" }]);
    await view.settled();
    expect(view.text()).toContain("[[新名字]]");
    expect(foldedIn(view)).toEqual([3]);
  });

  test.runIf(inChromium)("composing in a folded heading keeps it folded", async () => {
    const view = await folded();
    await placeCaret(view, 1, 5);
    await cdp().send("Input.imeSetComposition", { text: "ㄗ", selectionStart: 1, selectionEnd: 1 });
    await cdp().send("Input.insertText", { text: "字" });
    await view.settled();
    expect(view.text()).toBe(NOTE.replace("標題", "標題字"));
    expect(foldedIn(view)).toEqual([1]);
  });
});

describe("folding list items", () => {
  /** Of every kind, each on a line with a deeper one under it but the last. */
  const LISTS = [
    "- 圓點",
    "  - [ ] 勾選框",
    "    1. 有序",
    "       - 深",
    "10. 兩位數",
    "    - [x] 做完",
    "- [ ] 買票 ^t-1",
    "  - 訂位",
    "",
    "    寫在下面",
    "- 沒有下層",
    "",
    "正文",
  ].join("\n");
  const tasks: EditorOptions["tasks"] = {
    tagOf: (id) => (id === "t-1" ? { text: "明天" } : undefined),
    choose: () => {},
    finishing: () => [],
    linkMoved: () => {},
  };
  const mountLists = async () => {
    const view = mount(LISTS, { tasks });
    await placeCaret(view, 12, 0);
    return view;
  };

  test("an item of any kind hides the deeper ones right under it; one with none has no toggle", async () => {
    const view = await mountLists();
    expect(foldsOf(view).flatMap((fold, line) => (fold === undefined ? [] : [line]))).toEqual([
      0, 1, 2, 4, 6,
    ]);
    for (const [line, hidden] of [
      [2, [3]],
      [1, [2, 3]],
      [0, [1, 2, 3]],
      [4, [1, 2, 3, 5]],
      [6, [1, 2, 3, 5, 7, 8, 9]],
    ] as const) {
      await press(view, line);
      expect(hiddenIn(view)).toEqual(hidden);
    }
    expect(view.text()).toBe(LISTS);
    // Opened again, those inside are as they were.
    await press(view, 0);
    expect(foldedIn(view)).toEqual([1, 2, 4, 6]);
  });

  test("the toggle is left of the bullet, the number or the box, over neither, at every level", async () => {
    const view = await mountLists();
    /** A bullet is 5px wide and a box 12, `marker-gap` left of the text; a number is text itself. */
    const drawn = { 0: 5, 1: 12, 2: undefined, 4: undefined, 6: 12 };
    for (const [at, width] of Object.entries(drawn)) {
      const line = Number(at);
      const element = lineAt(view, line);
      const { left, top } = element.getBoundingClientRect();
      const text = left + parseFloat(getComputedStyle(element).paddingInlineStart);
      const number = (element.textContent ?? "").search(/\d/);
      const marker = width === undefined ? charBox(view, line, number).left : text - 8 - width;
      const toggle = toggleOf(view, line).getBoundingClientRect();
      const gap = marker - toggle.right;
      expect([line, gap > 0 && gap < 12]).toEqual([line, true]);
      expect(toggle.top).toBeCloseTo(top, 0);
    }
  });

  test("a folded bullet keeps its toggle while the caret at its start shows the raw mark", async () => {
    const view = await mountLists();
    await press(view, 0);
    await placeCaret(view, 0, 2);
    expect(lineAt(view, 0).hasAttribute("data-show-source")).toBe(true);
    expect(getComputedStyle(toggleOf(view, 0)).visibility).toBe("visible");
    await press(view, 0);
    expect(foldedIn(view)).toEqual([]);
  });

  test("a click on a box beside it still ticks it, and folds nothing", async () => {
    const view = await mountLists();
    const mark = lineAt(view, 1).querySelector(".kushi-task-mark") ?? panic("no box");
    const { right, top, height } = mark.getBoundingClientRect();
    for (const inside of [1, 11]) {
      await mouse.move(right - inside, top + height / 2);
      await mouse.click(right - inside, top + height / 2);
      await view.settled();
      expect(view.text().includes("- [x] 勾選框")).toBe(inside === 1);
    }
    expect(foldedIn(view)).toEqual([]);
  });

  test("the ⋯ is after a task's day, and before what a checkbox under the pointer has", async () => {
    const view = await mountLists();
    await press(view, 6);
    await press(view, 1);
    const right = (line: number, selector: string) =>
      lineAt(view, line).querySelector(selector)?.getBoundingClientRect().right ?? panic(selector);
    expect(moreOf(view, 6).getBoundingClientRect().left).toBeGreaterThanOrEqual(
      right(6, ".kushi-task-tag") - 1,
    );
    expect(moreOf(view, 1).nextElementSibling?.className).toBe("kushi-task-tag");
    await userEvent.click(moreOf(view, 6));
    expect(foldedIn(view)).toEqual([1]);
  });

  test("indented, outdented, moved or deleted, what they hide is found anew, and the others stay", async () => {
    const view = mount("- 甲\n  - 乙\n- 丙\n- 丁\n  - 戊\n- 己");
    await placeCaret(view, 5, 3);
    await press(view, 3);
    await press(view, 0);
    await placeCaret(view, 2, 3);
    // 丙 goes under 甲, which opens for the caret in it.
    await keys(view, "{Tab}");
    expect(foldsOf(view)).toEqual([
      "unfolded",
      undefined,
      undefined,
      "folded",
      undefined,
      undefined,
    ]);
    await press(view, 0);
    expect(hiddenIn(view)).toEqual([1, 2, 4]);
    // 己 goes under 丁, which opens likewise; out again, that is as it was left.
    await placeCaret(view, 5, 3);
    await keys(view, "{Tab}");
    expect(foldedIn(view)).toEqual([0]);
    await keys(view, "{Shift>}{Tab}{/Shift}");
    expect(foldsOf(view)[3]).toBe("unfolded");
    // Without 戊, nothing is left under 丁.
    await placeCaret(view, 4, 5);
    await keys(view, "{Shift>}{Home}{Home}{/Shift}{Backspace}{Backspace}{Backspace}{Backspace}");
    expect(foldsOf(view)[3]).toBeUndefined();
    expect(foldedIn(view)).toEqual([0]);
  });

  test("Enter at the end of a folded item unfolds it; deleting the item below leaves it folded", async () => {
    const view = mount("- 甲\n  - 乙\n- 丙\n- 丁");
    await placeCaret(view, 3, 3);
    await press(view, 0);
    await placeCaret(view, 3, 3);
    await keys(view, "{Backspace}{Backspace}{Backspace}");
    expect(foldedIn(view)).toEqual([0]);
    await placeCaret(view, 0, 3);
    await keys(view, "{Enter}新");
    expect(view.text().startsWith("- 甲\n- 新\n  - 乙")).toBe(true);
    expect(foldedIn(view)).toEqual([]);
  });

  test("全部收合 leaves lists as they are, 全部展開 opens them", async () => {
    const view = mount("# 一\n- 甲\n  - 乙\n# 二\n- 丙\n  - 丁");
    await press(view, 1);
    view.folding()?.foldAll?.();
    await view.settled();
    expect(foldedIn(view)).toEqual([0, 1, 3]);
    view.folding()?.unfoldAll?.();
    await view.settled();
    expect(foldedIn(view)).toEqual([]);
  });
});

describe("the browser's find in page", () => {
  test("what a folded heading hides can be found, and shows once it is", async () => {
    const view = mount("# 外\n## 內\n字\n```\n碼\n```\n# 後");
    await press(view, 1);
    await press(view, 0);
    const block = lineAt(view, 4).closest("[hidden]") ?? panic("the code is not hidden");
    expect(block.getAttribute("hidden")).toBe("until-found");
    block.dispatchEvent(new Event("beforematch", { bubbles: true }));
    expect(foldedIn(view)).toEqual([]);
    expect(hiddenIn(view)).toEqual([]);
  });
});

test("what is hidden in a long note can be found too, a moment later", async () => {
  const view = mount(`# 一\n${"字\n".repeat(250)}# 二\n字`);
  await press(view, 0);
  expect(hiddenIn(view)).toHaveLength(250);
  const last = lineAt(view, 250);
  expect(last.getBoundingClientRect().height).toBe(0);
  await expect.poll(() => last.getAttribute("hidden")).toBe("until-found");
  await press(view, 0);
  expect(hiddenIn(view)).toEqual([]);
});

describe("with a finger", () => {
  const asTouch = () => {
    document.documentElement.dataset["touch"] = "";
    onTestFinished(() => {
      delete document.documentElement.dataset["touch"];
    });
  };

  test("the toggle is always there, right of the text, faint, as large as a finger needs", async () => {
    asTouch();
    const view = mount(NOTE);
    const line = lineAt(view, 1).getBoundingClientRect();
    const toggle = toggleOf(view, 1);
    const look = () => [opacityOf(toggle), getComputedStyle(toggle).color];
    expect(look()).toEqual(["1", "rgb(1, 2, 3)"]);
    const box = toggle.getBoundingClientRect();
    expect([box.width, box.height, box.right - line.right]).toEqual([44, 44, 24]);
    await press(view, 1);
    await mouse.move(5, 700);
    expect(look()).toEqual(["1", "rgb(1, 2, 3)"]);
  });

  test("a list item's is as tall as the item, over no line above or below it", async () => {
    asTouch();
    const long = "整理要帶的東西，衣服和充電器都先放在同一個地方，".repeat(6);
    const view = mount(`- 甲\n  - ${long}\n    - [ ] 乙\n      - 丙`);
    for (const line of [0, 1, 2]) {
      const item = lineAt(view, line).getBoundingClientRect();
      const toggle = toggleOf(view, line);
      const box = toggle.getBoundingClientRect();
      expect([box.top, box.bottom, box.width, box.right - item.right]).toEqual([
        item.top,
        item.bottom,
        44,
        24,
      ]);
      // The chevron is on its first row.
      const { top, height } = getComputedStyle(toggle, "::before");
      const row = parseFloat(getComputedStyle(lineAt(view, line)).lineHeight);
      expect(parseFloat(top) + parseFloat(height) / 2).toBeCloseTo(row / 2, 0);
    }
  });

  test("the text wraps the same with it and without it", () => {
    asTouch();
    const long = `## ${"很長的標題".repeat(40)}`;
    const height = (text: string) => lineAt(mount(text), 0).getBoundingClientRect().height;
    expect(height(`${long}\n字`)).toBe(height(`${long}\n# 後`));
  });
});

test("a line hidden on its own that comes to be a table's row shows once unfolded", async () => {
  const table = "# 標題\n| a | b |\n|---|---|\n| c | d |\n";
  const view = mount(`${table}\n| e | f |\n結尾`);
  const tableToggle = view.element.querySelector<HTMLElement>(".kushi-table-toggle");
  (tableToggle ?? panic("no table toggle")).click();
  await view.settled();
  await placeCaret(view, 0, 4);
  await press(view, 0);
  view.content.replaceAll(`${table}| e | f |\n結尾`);
  await view.settled();
  expect(hiddenIn(view)).toEqual([1, 2, 3, 4, 5]);
  await press(view, 0);
  expect(hiddenIn(view)).toEqual([]);
});
