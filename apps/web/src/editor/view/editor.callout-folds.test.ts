import { afterEach, describe, expect, onTestFinished, test } from "vitest";
import { cdp, userEvent } from "vitest/browser";
import { panic } from "@kushi/core/lib/result/index.ts";
import { type EditorView, mountEditor } from "./index.ts";
import {
  charBox,
  inChromium,
  lineAt,
  mountForTest as mount,
  mouse,
  placeCaret,
  unmountAll,
  withClipboard,
} from "./testing.ts";
import { snapshotOf } from "./snapshot.ts";

afterEach(unmountAll);

const NOTE = "前\n> [!info]- 標題\n> 內容\n> 更多\n後";

const foldsOf = (view: EditorView) =>
  snapshotOf(view)
    .lines.map(({ fold }) => fold)
    .filter((fold) => fold !== undefined);
const isShown = (view: EditorView, line: number): boolean => lineAt(view, line).checkVisibility();
const caretOf = (view: EditorView) => view.state().selection.focus;

/** The toggle of the callout with its title on `line`. */
const toggleOf = (view: EditorView, line: number): HTMLElement =>
  lineAt(view, line).parentElement?.querySelector<HTMLElement>(":scope > button") ??
  panic(`line ${line} has no toggle`);

const press = async (view: EditorView, line: number) => {
  await userEvent.click(toggleOf(view, line));
  await view.settled();
};

const keys = async (view: EditorView, text: string) => {
  await userEvent.keyboard(text);
  await view.settled();
};

describe("folding a callout", () => {
  test("a note opens with - folded and + unfolded; without either there is no toggle", () => {
    const view = mount("> [!info]- 一\n> 內容\n\n> [!info]+ 二\n> 內容\n\n> [!info] 三\n> 內容");
    expect(foldsOf(view)).toEqual(["folded", "unfolded"]);
    expect([0, 1, 3, 4, 6, 7].map((line) => isShown(view, line))).toEqual([
      true,
      false,
      true,
      true,
      true,
      true,
    ]);
    expect(lineAt(view, 6).parentElement?.querySelector("button")).toBeNull();
  });

  test("its toggle is named after the title and tells whether it is unfolded", async () => {
    const view = mount(
      "前\n> [!info]- 一個 **標題** 和 [連結](https://a.example)\n> 內容\n\n> [!tip]+",
    );
    expect(toggleOf(view, 1).ariaLabel).toBe("一個 標題 和 連結");
    expect(toggleOf(view, 1).ariaExpanded).toBe("false");
    expect(toggleOf(view, 4).ariaLabel).toBe("Tip");
    await press(view, 1);
    expect(toggleOf(view, 1).ariaExpanded).toBe("true");
  });

  test("the toggle leaves the note, the undo steps, the caret and the focus as they are", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 4, 1);
    await keys(view, "面");
    await press(view, 1);
    expect(foldsOf(view)).toEqual(["unfolded"]);
    expect(caretOf(view)).toEqual({ line: 4, column: 2 });
    expect(document.activeElement).toBe(view.element);
    await press(view, 1);
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(view.text()).toBe(`${NOTE}面`);
    await keys(view, "{Control>}z{/Control}");
    expect(view.text()).toBe(NOTE);
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("in a note just opened, the toggle neither takes the focus nor shows any source", async () => {
    // The mounted editor's host carries the design tokens; this one is given no focus.
    const { element } = mount("");
    const host = element.parentElement?.parentElement ?? panic("no host");
    element.blur();
    // Its selection has been told of before the next editor listens.
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    const view = mountEditor(host, "> [!info]- 標題\n> 內容");
    onTestFinished(() => view.destroy());
    await press(view, 0);
    await press(view, 0);
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(document.activeElement).not.toBe(view.element);
    expect(snapshotOf(view).lines[0]?.showsCalloutSource).toBe(false);
  });

  test("a caret in what folds goes to the end of the title", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 2, 3);
    expect(foldsOf(view)).toEqual(["unfolded"]);
    await press(view, 1);
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(caretOf(view)).toEqual({ line: 1, column: 13 });
  });

  test("folded from inside, the title stays one, to be pressed again; typing shows its source", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 2, 3);
    await press(view, 1);
    const showsSource = () => snapshotOf(view).lines[1]?.showsCalloutSource;
    expect(showsSource()).toBe(false);
    await press(view, 1);
    await press(view, 1);
    expect(foldsOf(view)).toEqual(["folded"]);
    await keys(view, "字");
    expect(view.text()).toBe(NOTE.replace("標題", "標題字"));
    expect(showsSource()).toBe(true);
  });

  test("a key on the toggle folds and keeps the focus there", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 2, 3);
    const toggle = toggleOf(view, 1);
    toggle.focus();
    await keys(view, "{Enter}");
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(document.activeElement).toBe(toggle);
  });

  test.runIf(inChromium)(
    "pressing the toggle during a composition ends it, then folds",
    async () => {
      const view = mount(NOTE);
      await placeCaret(view, 4, 1);
      await cdp().send("Input.imeSetComposition", {
        text: "ㄗ",
        selectionStart: 1,
        selectionEnd: 1,
      });
      expect(view.composing()).toBe(true);
      await userEvent.click(toggleOf(view, 1));
      await expect.poll(() => foldsOf(view)).toEqual(["unfolded"]);
      expect(view.composing()).toBe(false);
      expect(view.text()).toBe(`${NOTE}ㄗ`);
      expect(document.activeElement).toBe(view.element);
    },
  );

  test("a click on the title places the caret and folds nothing", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 0);
    const box = charBox(view, 1, 12);
    await mouse.click(box.left + 1, box.top + box.height / 2);
    await view.settled();
    expect(caretOf(view)).toEqual({ line: 1, column: 12 });
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(toggleOf(view, 1).checkVisibility({ visibilityProperty: true })).toBe(false);
  });

  test("one inside another folds by itself, and keeps its state while the outer is folded", async () => {
    const view = mount("> [!info]+ 外\n> 內容\n> > [!tip]- 內\n> > 裡面\n> 外面\n後");
    await placeCaret(view, 5, 0);
    expect([1, 2, 3, 4].map((line) => isShown(view, line))).toEqual([true, true, false, true]);
    await press(view, 0);
    expect([0, 1, 2, 3, 4].map((line) => isShown(view, line))).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    await press(view, 0);
    expect(foldsOf(view)).toEqual(["unfolded", "folded"]);
    await press(view, 2);
    expect([1, 2, 3, 4].map((line) => isShown(view, line))).toEqual([true, true, true, true]);
  });
});

describe("the caret and folded content", () => {
  test("↑ and ↓ skip it", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 12);
    await keys(view, "{ArrowDown}");
    expect(caretOf(view).line).toBe(4);
    await keys(view, "{ArrowUp}");
    expect(caretOf(view).line).toBe(1);
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("← and → skip it", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 13);
    await keys(view, "{ArrowRight}");
    expect(caretOf(view)).toEqual({ line: 4, column: 0 });
    await keys(view, "{ArrowLeft}");
    expect(caretOf(view)).toEqual({ line: 1, column: 13 });
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("→ stays when nothing comes after it", async () => {
    const view = mount("> [!info]- 標題\n> 內容");
    await placeCaret(view, 0, 13);
    await keys(view, "{ArrowRight}");
    expect(caretOf(view)).toEqual({ line: 0, column: 13 });
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("Ctrl+→ and Ctrl+End skip it", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 13);
    await keys(view, "{Control>}{ArrowRight}{/Control}");
    expect(caretOf(view).line).toBe(4);
    await keys(view, "{Control>}{End}{/Control}");
    expect(caretOf(view)).toEqual({ line: 4, column: 1 });
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("a caret put into it unfolds it, and undoing an edit in it does", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 2, 4);
    await keys(view, "字");
    await press(view, 1);
    await placeCaret(view, 4, 1);
    expect(foldsOf(view)).toEqual(["folded"]);
    await keys(view, "{Control>}z{/Control}");
    expect(view.text()).toBe(NOTE);
    expect(foldsOf(view)).toEqual(["unfolded"]);
  });
});

describe("selections and folded content", () => {
  test("select all takes it in, and it stays folded", async () => {
    for (const note of [NOTE, "> [!info]- 標題\n> 內容"]) {
      const view = mount(note);
      await placeCaret(view, 0, 0);
      await keys(view, "{Control>}a{/Control}");
      await withClipboard(async () => {
        await userEvent.copy();
        await placeCaret(view, 0, 0);
        await userEvent.paste();
        await view.settled();
      });
      expect(view.text()).toBe(note + note);
    }
  });

  test("a selection across it copies and cuts it whole, still folded until then", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 12);
    await keys(view, "{Shift>}{ArrowDown}{/Shift}");
    expect(foldsOf(view)).toEqual(["folded"]);
    expect(caretOf(view).line).toBe(4);
    view.select({ anchor: { line: 0, column: 1 }, focus: { line: 4, column: 0 } });
    await view.settled();
    await withClipboard(async () => {
      await userEvent.cut();
      await view.settled();
      expect(view.text()).toBe("前後");
      await userEvent.paste();
      await view.settled();
    });
    expect(view.text()).toBe(NOTE);
  });

  test("a triple click on the title does not take in what is folded", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 0, 0);
    const box = charBox(view, 1, 12);
    await userEvent.tripleClick(lineAt(view, 1), {
      position: {
        x: box.left - lineAt(view, 1).getBoundingClientRect().left + 1,
        y: box.height / 2,
      },
    });
    await view.settled();
    await keys(view, "新");
    expect(view.text()).toContain("> 內容\n> 更多");
  });
});

describe("editing around folded content", () => {
  test("Enter at the end of a folded title unfolds it, then breaks the line", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 13);
    await keys(view, "{Enter}新");
    expect(view.text()).toBe("前\n> [!info]- 標題\n> 新\n> 內容\n> 更多\n後");
    expect(foldsOf(view)).toEqual(["unfolded"]);
  });

  test("typing in a folded title keeps it folded; - typed in an open note folds nothing", async () => {
    const view = mount(`${NOTE}\n\n> [!tip] 二\n> 內容`);
    await placeCaret(view, 1, 13);
    await keys(view, "字");
    expect(foldsOf(view)).toEqual(["folded"]);
    await placeCaret(view, 6, 8);
    await keys(view, "-");
    expect(view.text()).toContain("> [!tip]- 二");
    expect(foldsOf(view)).toEqual(["folded", "unfolded"]);
  });

  test("lines added above and taken away keep each callout as it is", async () => {
    const view = mount(`${NOTE}\n> [!tip]- 二\n> 內容`);
    await press(view, 5);
    await placeCaret(view, 0, 1);
    await keys(view, "{Enter}{Enter}新");
    expect(foldsOf(view)).toEqual(["folded", "unfolded"]);
    await keys(view, "{Backspace}{Backspace}{Backspace}");
    expect(view.text()).toBe(`${NOTE}\n> [!tip]- 二\n> 內容`);
    expect(foldsOf(view)).toEqual(["folded", "unfolded"]);
  });

  test("deleting next to folded content first shows it, and only then deletes", async () => {
    for (const [line, column, key] of [
      [1, 13, "{Delete}"],
      [1, 13, "{Control>}{Delete}{/Control}"],
      [4, 0, "{Control>}{Backspace}{/Control}"],
    ] as const) {
      const view = mount(NOTE);
      await placeCaret(view, line, column);
      await keys(view, key);
      expect([key, view.text(), foldsOf(view)]).toEqual([key, NOTE, ["unfolded"]]);
      const drawn = view.element.parentElement
        ?.querySelector(".kushi-caret")
        ?.getBoundingClientRect();
      const { top, bottom } = lineAt(view, line).getBoundingClientRect();
      expect(drawn !== undefined && drawn.top < bottom && drawn.bottom > top).toBe(true);
      await keys(view, key);
      expect(view.text()).not.toBe(NOTE);
    }
  });

  test.runIf(inChromium)(
    "composing over a selection across it replaces all of it, as when unfolded",
    async () => {
      const typed: string[] = [];
      for (const note of [NOTE, NOTE.replace("]-", "]")]) {
        const view = mount(note);
        view.select({ anchor: { line: 0, column: 1 }, focus: { line: 4, column: 0 } });
        await view.settled();
        await cdp().send("Input.imeSetComposition", {
          text: "ㄗ",
          selectionStart: 1,
          selectionEnd: 1,
        });
        await cdp().send("Input.insertText", { text: "字" });
        await view.settled();
        typed.push(view.text());
      }
      expect(typed[0]).toBe(typed[1]);
      expect(typed[0]).not.toContain("內容");
    },
  );

  test.runIf(inChromium)("composing in a folded title keeps it folded", async () => {
    const view = mount(NOTE);
    await placeCaret(view, 1, 13);
    await cdp().send("Input.imeSetComposition", { text: "ㄗ", selectionStart: 1, selectionEnd: 1 });
    await cdp().send("Input.insertText", { text: "字" });
    await view.settled();
    expect(view.text()).toBe(NOTE.replace("標題", "標題字"));
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("a task's box is checked with the caret at the end of a folded title", async () => {
    const view = mount(`- [ ] 事\n\n${NOTE}`);
    await placeCaret(view, 3, 13);
    const line = lineAt(view, 0).getBoundingClientRect();
    await mouse.click(line.left + 24 - 8 - 5, line.top + line.height / 2);
    await view.settled();
    expect(view.text()).toBe(`- [x] 事\n\n${NOTE}`);
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("a quote written right above and left again keeps it folded", async () => {
    const view = mount(NOTE.replace("前", ""));
    await placeCaret(view, 0, 0);
    await keys(view, "> 引用{Enter}{Enter}");
    expect(view.text()).toBe(NOTE.replace("前", "> 引用\n"));
    expect(foldsOf(view)).toEqual(["folded"]);
  });

  test("links rewritten from outside in folded content leave it folded", async () => {
    const view = mount("前\n> [!info]- 標題\n> [[舊]]\n後");
    await placeCaret(view, 3, 1);
    view.content.replace(() => [{ line: 2, from: 4, to: 5, text: "新名字" }]);
    await view.settled();
    expect(view.text()).toContain("[[新名字]]");
    expect(foldsOf(view)).toEqual(["folded"]);
  });
});
